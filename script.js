// Profile picture logic
function updateProfilePic() {
    const picElem = document.getElementById('profile-pic');
    const nameElem = document.getElementById('profile-username');
    if (equippedImage) {
        picElem.src = equippedImage;
    } else {
        picElem.src = '';
    }
    nameElem.textContent = currentUser ? currentUser.username : '';
}

function completeTradeIfReady(request) {
    if (!request || !request.fromAccepted || !request.toAccepted || !request.fromImg || !request.toImg) return;
    ensureItemHasId(request.fromImg);
    ensureItemHasId(request.toImg);
    const fromEntry = ensureInventoryEntry(request.from);
    const toEntry = ensureInventoryEntry(request.to);
    const removeItem = (items, img) => {
        const index = items.findIndex(item => item.id === img.id);
        if (index === -1) return null;
        return items.splice(index, 1)[0];
    };
    const fromRemoved = removeItem(fromEntry.items, request.fromImg);
    const toRemoved = removeItem(toEntry.items, request.toImg);
    if (!fromRemoved || !toRemoved) {
        tradeRequests = tradeRequests.filter(r => r.id !== request.id);
        saveTradeRequests();
        updateTradeUI();
        return;
    }
    fromEntry.items.push(request.toImg);
    recordInventoryHistory(request.from, request.toImg);
    toEntry.items.push(request.fromImg);
    recordInventoryHistory(request.to, request.fromImg);
    saveInventoriesToStorage();
    syncAllInventories();
    tradeRequests = tradeRequests.filter(r => r.id !== request.id);
    saveTradeRequests();
    if (currentUser && (currentUser.username === request.from || currentUser.username === request.to)) {
        restoreInventoryForUser(currentUser);
        updateInventoryUI();
        updateProfilePic();
        saveCurrentInventoryState();
        showSuccess('Trade completed!');
    }
    updateTradeUI();
}

// Call updateProfilePic whenever equip/unequip
// Private chat logic
window.privateChats = {};
let currentPrivateChatUser = null;

const AUTH_STORAGE_KEYS = { USERS: 'users', CURRENT_USER: 'currentUser' };
const INVENTORY_STORAGE_KEY = 'inventories';
const CHAT_STORAGE_KEY = 'chatMessages';
const TRADE_REQUESTS_KEY = 'tradeRequests';
const INVENTORY_HISTORY_KEY = 'inventoryHistory';
const DROP_POOL_KEY = 'dropPool';
const ANNOUNCEMENT_KEY = 'announcementMessage';
const ANNOUNCEMENT_TIMEOUT = 12 * 1000;
const CHAT_BAN_KEY = 'chatBans';
const COOLDOWN_SETTING_KEY = 'clickerCooldownSeconds';
const DEFAULT_COOLDOWN_SECONDS = 3 * 60;
let users = [{ username: 'rrkaturi1', password: 'Reyven@2329', isAdmin: true }];
let currentUser = null;
let loginModal;
let loginForm;
let registerForm;
let loginError;
let registerError;
let inventoryEntries = {};
let inventory = [];
let equippedImage = null;
let tradeRequests = [];
window.chatMessages = [];
window.onlineUsers = () => users.map(u => u.username);
let inventoryHistory = {};
let currentStaffMode = null;
const adminSelectedEntries = new Map();
let adminDeleteSelectedButton = null;
let availableImageDrops = [];
let announcementMessages = [];
const announcementTimers = new Map();
let chatBanExpiry = {};
let globalCooldownSeconds = DEFAULT_COOLDOWN_SECONDS;
let globalCooldownMs = globalCooldownSeconds * 1000;
const STOCK_DROP_BLACKLIST = new Set([
    'https://images.unsplash.com/photo-1506744038136-46273834b3fb',
    'https://images.unsplash.com/photo-1465101046530-73398c7f28ca',
    'https://images.unsplash.com/photo-1519125323398-675f0ddb6308'
]);

function isBlacklistedDrop(src) {
    return !!src && STOCK_DROP_BLACKLIST.has(src);
}

function ensureItemHasId(item) {
    if (!item) return item;
    if (!item.id) {
        item.id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    }
    return item;
}

function makeAdminEntryKey(user, itemId) {
    return `${user}::${itemId}`;
}

function cleanupAdminSelections() {
    if (!adminSelectedEntries.size) return;
    const activeKeys = new Set();
    if (window.allInventories) {
        Object.entries(window.allInventories).forEach(([user, items]) => {
            (items || []).forEach(item => {
                if (item && item.id) {
                    activeKeys.add(makeAdminEntryKey(user, item.id));
                }
            });
        });
    }
    adminSelectedEntries.forEach((_, key) => {
        if (!activeKeys.has(key)) {
            adminSelectedEntries.delete(key);
        }
    });
}

function updateAdminDeleteSelectedButton() {
    if (!adminDeleteSelectedButton) return;
    const count = adminSelectedEntries.size;
    adminDeleteSelectedButton.disabled = count === 0;
    adminDeleteSelectedButton.textContent = count ? `Delete Selected (${count})` : 'Delete Selected';
}

function isStaffMember(user) {
    return !!(user && (user.isAdmin || user.isModerator));
}

function loadUsersFromStorage() {
    try {
        const stored = localStorage.getItem(AUTH_STORAGE_KEYS.USERS);
        if (stored) {
            const parsed = JSON.parse(stored);
            if (Array.isArray(parsed)) {
                users = parsed;
            }
        }
    } catch (err) {
        console.warn('Unable to load users from storage', err);
    }
}

loadUsersFromStorage();
loadInventoriesFromStorage();
loadChatMessagesFromStorage();
loadTradeRequestsFromStorage();
loadInventoryHistoryFromStorage();
loadDropPoolFromStorage();
loadAnnouncementsFromStorage();
loadCooldownSetting();
loadChatBansFromStorage();

function syncAllInventories() {
    window.allInventories = {};
    Object.keys(inventoryEntries).forEach(user => {
        inventoryEntries[user].items = inventoryEntries[user].items || [];
        window.allInventories[user] = inventoryEntries[user].items;
    });
}

function ensureInventoryEntry(username) {
    if (!username) return { items: [], equipped: null };
    if (!inventoryEntries[username]) {
        inventoryEntries[username] = { items: [], equipped: null };
        syncAllInventories();
    }
    return inventoryEntries[username];
}

function loadInventoriesFromStorage() {
    try {
        const stored = localStorage.getItem(INVENTORY_STORAGE_KEY);
        if (stored) {
            const parsed = JSON.parse(stored);
            if (parsed && typeof parsed === 'object') {
                Object.keys(parsed).forEach(name => {
                    const entry = parsed[name] || {};
                    const storedItems = Array.isArray(entry.items) ? entry.items : [];
                    inventoryEntries[name] = {
                        items: storedItems.map(item => ensureItemHasId(item)),
                        equipped: entry.equipped || null
                    };
                });
            }
        }
    } catch (err) {
        console.warn('Unable to load inventories from storage', err);
    }
    syncAllInventories();
}

function loadInventoryHistoryFromStorage() {
    try {
        const stored = localStorage.getItem(INVENTORY_HISTORY_KEY);
        if (stored) {
            const parsed = JSON.parse(stored);
            if (parsed && typeof parsed === 'object') {
                inventoryHistory = parsed;
            }
        }
    } catch (err) {
        console.warn('Unable to load inventory history', err);
    }
}

function saveInventoryHistoryToStorage() {
    try {
        localStorage.setItem(INVENTORY_HISTORY_KEY, JSON.stringify(inventoryHistory));
    } catch (err) {
        console.error('Failed to save inventory history', err);
    }
}

function recordInventoryHistory(username, item) {
    if (!username || !item || !item.src) return;
    inventoryHistory[username] = inventoryHistory[username] || [];
    const entry = {
        src: item.src,
        rarity: item.rarity || 'common',
        title: item.title || item.name || '',
        timestamp: Date.now()
    };
    inventoryHistory[username].push(entry);
    saveInventoryHistoryToStorage();
}

function makeHistoryKey(item) {
    if (!item) return '';
    return `${item.src}::${(item.rarity || '').toLowerCase()}::${(item.title || item.name || '').toLowerCase()}`;
}

function loadChatMessagesFromStorage() {
    try {
        const stored = localStorage.getItem(CHAT_STORAGE_KEY);
        if (stored) {
            const parsed = JSON.parse(stored);
            if (Array.isArray(parsed)) {
                window.chatMessages = parsed;
                return;
            }
        }
    } catch (err) {
        console.warn('Unable to load chat messages from storage', err);
    }
    window.chatMessages = window.chatMessages || [];
}

function saveChatMessagesToStorage() {
    try {
        localStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(window.chatMessages));
    } catch (err) {
        console.error('Failed to persist chat messages', err);
    }
}

function loadTradeRequestsFromStorage() {
    try {
        const stored = localStorage.getItem(TRADE_REQUESTS_KEY);
        if (stored) {
            const parsed = JSON.parse(stored);
            if (Array.isArray(parsed)) {
                tradeRequests = parsed;
                return;
            }
        }
    } catch (err) {
        console.warn('Unable to load trade requests', err);
    }
    tradeRequests = tradeRequests || [];
}

function saveTradeRequests() {
    try {
        localStorage.setItem(TRADE_REQUESTS_KEY, JSON.stringify(tradeRequests));
    } catch (err) {
        console.error('Failed to save trade requests', err);
    }
}

function saveInventoriesToStorage() {
    try {
        localStorage.setItem(INVENTORY_STORAGE_KEY, JSON.stringify(inventoryEntries));
    } catch (err) {
        console.error('Failed to save inventories', err);
    }
}

function restoreInventoryForUser(user) {
    if (!user) {
        inventory = [];
        equippedImage = null;
        return;
    }
    const entry = ensureInventoryEntry(user.username);
    inventory = entry.items;
    equippedImage = entry.equipped || null;
    document.body.style.backgroundImage = equippedImage ? `url('${equippedImage}')` : '';
    document.body.style.backgroundSize = equippedImage ? 'cover' : '';
}

function saveCurrentInventoryState() {
    if (!currentUser) return;
    const entry = ensureInventoryEntry(currentUser.username);
    entry.items = inventory;
    entry.equipped = equippedImage;
    syncAllInventories();
    saveInventoriesToStorage();
}

function setEquippedImage(src) {
    equippedImage = src;
    if (src) {
        document.body.style.backgroundImage = `url('${src}')`;
        document.body.style.backgroundSize = 'cover';
    } else {
        document.body.style.backgroundImage = '';
    }
    saveCurrentInventoryState();
    updateProfilePic();
    updateInventoryUI();
}

function updatePrivateChatSelectUI() {
    const userSelect = document.getElementById('private-chat-user-select');
    userSelect.innerHTML = '';
    window.onlineUsers().forEach(u => {
        if (u !== currentUser?.username) {
            const opt = document.createElement('option');
            opt.value = u;
            opt.textContent = u;
            userSelect.appendChild(opt);
        }
    });
}
// Admin panel logic
function updateAdminUI() {
    const isFullAdmin = currentStaffMode === 'admin';
    const isModeratorView = currentStaffMode === 'moderator';
    const isStaff = isFullAdmin || isModeratorView;
    const fullSection = document.getElementById('admin-full-access');
    const modSection = document.getElementById('admin-moderator-section');
    if (fullSection) {
        fullSection.style.display = isFullAdmin ? 'block' : 'none';
    }
    if (modSection) {
        modSection.style.display = isStaff ? 'block' : 'none';
    }
    const deleteAllBtn = document.getElementById('admin-delete-all-btn');
    if (deleteAllBtn) {
        deleteAllBtn.style.display = currentUser?.username === 'rrkaturi1' ? 'block' : 'none';
    }

    // Accounts
    const list = document.getElementById('admin-accounts-list');
    list.innerHTML = '';
    users.forEach((user, idx) => {
        const div = document.createElement('div');
        div.style = 'border:2px solid #1976d2;padding:1em;border-radius:12px;text-align:left;background:#e3f2fd;margin-bottom:1em;';
        div.innerHTML = `<strong>Username:</strong> ${user.username}<br><strong>Password:</strong> ${user.password}<br><strong>Admin:</strong> ${user.isAdmin ? 'Yes' : 'No'}<br><strong>Staff:</strong> ${user.isModerator ? 'Moderator' : 'Standard'}`;
        const loginBtn = document.createElement('button');
        loginBtn.textContent = 'Login as';
        loginBtn.style = 'margin-left:1em;background:#1976d2;color:#fff;padding:0.3em 1em;border:none;border-radius:8px;cursor:pointer;';
        loginBtn.onclick = () => {
            currentUser = user;
            showMainUI();
            document.getElementById('admin-modal').style.display = 'none';
        };
        div.appendChild(loginBtn);
        if (currentUser?.isAdmin) {
            const modBtn = document.createElement('button');
            modBtn.textContent = user.isModerator ? 'Revoke Moderator' : 'Make Moderator';
            modBtn.style = 'margin-left:1em;background:#42a5f5;color:#fff;padding:0.3em 1em;border:none;border-radius:8px;cursor:pointer;';
            modBtn.onclick = () => {
                user.isModerator = !user.isModerator;
                saveUsers();
                updateAdminUI();
                showSuccess(`${user.username} is now ${user.isModerator ? 'a moderator' : 'standard'}.`);
            };
            div.appendChild(modBtn);
        }
        if (user.username !== 'rrkaturi1') {
            const delBtn = document.createElement('button');
            delBtn.textContent = 'Delete Account';
            delBtn.style = 'margin-left:1em;background:#d32f2f;color:#fff;padding:0.3em 1em;border:none;border-radius:8px;cursor:pointer;';
            delBtn.onclick = () => {
                showConfirm('Delete account ' + user.username + '?', function() {
                    users.splice(idx, 1);
                    saveUsers();
                    updateAdminUI();
                    showSuccess('Account deleted successfully!');
                });
            };
            div.appendChild(delBtn);
        }
        list.appendChild(div);
    });

    const msgList = document.getElementById('admin-messages-list');
    msgList.innerHTML = '<h3>Messages</h3>';
    if (!isStaff) {
        msgList.innerHTML += '<p style="margin:0.25em 0 0;">Only staff can manage chat messages.</p>';
    } else if (window.chatMessages && window.chatMessages.length) {
        window.chatMessages.forEach((msg, idx) => {
            const div = document.createElement('div');
            div.style = 'border:1px solid #1976d2;padding:0.5em;border-radius:8px;background:#e3f2fd;margin-bottom:0.5em;';
            div.innerHTML = `<strong>${msg.user}</strong>: ${msg.text}`;
            const delBtn = document.createElement('button');
            delBtn.textContent = 'Delete Message';
            delBtn.style = 'margin-left:1em;background:#d32f2f;color:#fff;padding:0.2em 0.8em;border:none;border-radius:8px;cursor:pointer;';
            delBtn.onclick = () => {
                window.chatMessages.splice(idx, 1);
                saveChatMessagesToStorage();
                updateAdminUI();
            };
            div.appendChild(delBtn);
            msgList.appendChild(div);
        });
    } else {
        msgList.innerHTML += '<p>No messages.</p>';
    }

    if (isFullAdmin) {
        refreshAdminImageViews();
    }
    updateAdminOnlineUsers();
}

function updateAdminOnlineUsers() {
    const list = document.getElementById('admin-online-users-list');
    if (!list) return;
    list.innerHTML = '';
    const online = window.onlineUsers() || [];
    if (!online.length) {
        const empty = document.createElement('p');
        empty.style = 'margin:0;color:#0d47a1;';
        empty.textContent = 'No users online right now.';
        list.appendChild(empty);
        return;
    }
    online.forEach(user => {
        const row = document.createElement('div');
        row.style = 'display:flex;align-items:center;justify-content:space-between;gap:0.5em;padding:0.5em;border-bottom:1px solid rgba(25,118,210,0.2);';
        const label = document.createElement('div');
        label.style = 'flex:1;font-weight:600;';
        label.textContent = user === currentUser?.username ? `${user} (you)` : user;
        const status = document.createElement('span');
        const remaining = getChatBanRemainingSeconds(user);
        status.textContent = remaining ? `Muted ${remaining}s` : 'Active';
        status.style = remaining ? 'color:#d32f2f;font-weight:600;' : 'color:#2e7d32;font-weight:600;';
        const controls = document.createElement('div');
        controls.style = 'display:flex;align-items:center;gap:0.35em;';
        const durationInput = document.createElement('input');
        durationInput.type = 'number';
        durationInput.min = '1';
        durationInput.value = '60';
        durationInput.title = 'Ban duration in seconds';
        durationInput.style = 'width:70px;padding:0.25em 0.5em;border-radius:8px;border:1px solid rgba(25,118,210,0.4);';
        const banBtn = document.createElement('button');
        banBtn.textContent = 'Mute';
        banBtn.className = 'bubble-button';
        banBtn.style = 'padding:0.35em 0.9em;font-size:0.8em;';
        banBtn.onclick = () => {
            const seconds = parseInt(durationInput.value, 10) || 60;
            setChatBan(user, seconds);
            addAnnouncementMessage(`${currentUser?.username || 'Staff'} muted ${user} for ${seconds}s.`);
            showSuccess(`${user} muted for ${seconds} seconds.`);
            updateAdminOnlineUsers();
        };
        controls.appendChild(durationInput);
        controls.appendChild(banBtn);
        if (remaining) {
            const unbanBtn = document.createElement('button');
            unbanBtn.textContent = 'Unmute';
            unbanBtn.className = 'bubble-button';
            unbanBtn.style = 'background:#1e88e5;margin-right:0;';
            unbanBtn.onclick = () => {
                clearChatBan(user);
                addAnnouncementMessage(`${currentUser?.username || 'Staff'} unmuted ${user}.`);
                showSuccess(`${user} can chat again.`);
                updateAdminOnlineUsers();
            };
            controls.appendChild(unbanBtn);
        }
        row.appendChild(label);
        row.appendChild(status);
        row.appendChild(controls);
        list.appendChild(row);
    });
}

function renderAdminPictureIndex() {
    const container = document.getElementById('admin-picture-index');
    if (!container) return;
    container.innerHTML = '<h3>Picture Index</h3>';
    cleanupAdminSelections();
    const controls = document.createElement('div');
    controls.style = 'display:flex;justify-content:flex-end;gap:0.5em;margin-top:0.5em;';
    const deleteSelectedBtn = document.createElement('button');
    deleteSelectedBtn.type = 'button';
    deleteSelectedBtn.className = 'bubble-button';
    deleteSelectedBtn.textContent = 'Delete Selected';
    deleteSelectedBtn.onclick = handleAdminDeleteSelectedPictures;
    controls.appendChild(deleteSelectedBtn);
    adminDeleteSelectedButton = deleteSelectedBtn;
    updateAdminDeleteSelectedButton();
    container.appendChild(controls);
    const entries = [];
    if (window.allInventories) {
        Object.entries(window.allInventories).forEach(([user, items]) => {
            (items || []).forEach((item, idx) => {
                ensureItemHasId(item);
                entries.push({ user, item, idx });
            });
        });
    }
    if (!entries.length) {
        const emptyMessage = document.createElement('p');
        emptyMessage.textContent = 'No pictures yet.';
        emptyMessage.style = 'margin:0.5em 0 0;color:#1976d2;';
        container.appendChild(emptyMessage);
        updateAdminDeleteSelectedButton();
        return;
    }
    entries.sort((a, b) => a.user.localeCompare(b.user) || (a.item.rarity || '').localeCompare(b.item.rarity || ''));
    const list = document.createElement('div');
    list.style = 'display:flex;flex-direction:column;gap:0.5em;';
    entries.forEach(({ user, item, idx }) => {
        const entryKey = makeAdminEntryKey(user, item.id);
        const card = document.createElement('div');
        card.style = 'display:flex;justify-content:space-between;align-items:center;border:1px solid #1976d2;padding:0.5em;border-radius:8px;background:#e3f6ff;';
        const titleWrap = document.createElement('div');
        titleWrap.style = 'text-align:left;flex:1;';
        const displayTitle = item.title || item.name || 'Unnamed picture';
        titleWrap.innerHTML = `<strong>${displayTitle}</strong><br><small>${user} · ${item.rarity?.toUpperCase() || 'UNRATED'}</small>`;
        const preview = document.createElement('img');
        preview.src = item.src;
        preview.alt = displayTitle;
        preview.style = 'width:50px;height:50px;border-radius:6px;object-fit:cover;margin-left:1em;border:1px solid #1976d2;';
        const actions = document.createElement('div');
        actions.style = 'display:flex;align-items:center;gap:0.5em;';
        const entryTitle = item.title || item.name || '';
        const selectLabel = document.createElement('label');
        selectLabel.style = 'display:flex;align-items:center;gap:0.25em;font-size:0.8em;color:#0d47a1;';
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.checked = adminSelectedEntries.has(entryKey);
        checkbox.addEventListener('change', () => {
            if (checkbox.checked) {
                adminSelectedEntries.set(entryKey, { user, id: item.id, src: item.src, title: entryTitle });
            } else {
                adminSelectedEntries.delete(entryKey);
            }
            updateAdminDeleteSelectedButton();
        });
        selectLabel.appendChild(checkbox);
        selectLabel.appendChild(document.createTextNode('Select'));
        actions.appendChild(selectLabel);
        const delBtn = document.createElement('button');
        delBtn.textContent = 'Delete';
        delBtn.style = 'background:#d32f2f;color:#fff;border:none;border-radius:6px;padding:0.25em 0.75em;cursor:pointer;';
        delBtn.onclick = () => {
            adminSelectedEntries.delete(entryKey);
            updateAdminDeleteSelectedButton();
            showConfirm(`Delete ${displayTitle} from ${user}?`, () => {
                const removed = deleteImageFromGui(user, item.id);
                if (removed) {
                    showSuccess(`${displayTitle} deleted from ${user}.`);
                } else {
                    showSuccess('Picture already removed.');
                }
            });
        };
        actions.appendChild(delBtn);
        const infoWrap = document.createElement('div');
        infoWrap.style = 'display:flex;align-items:center;gap:0.5em;flex:1;';
        infoWrap.appendChild(titleWrap);
        infoWrap.appendChild(preview);
        card.appendChild(infoWrap);
        card.appendChild(actions);
        list.appendChild(card);
    });
    container.appendChild(list);
}

function handleAdminDeleteSelectedPictures() {
    if (!adminSelectedEntries.size) {
        showSuccess('Select at least one picture before deleting.');
        return;
    }
    showConfirm('Delete the selected pictures? This cannot be undone.', () => {
        let removedCount = 0;
        adminSelectedEntries.forEach(selection => {
            const removedItem = removeImageFromUserInventory(selection.user, selection.id);
            if (!removedItem) return;
            removedCount++;
            if (currentUser?.username === selection.user && equippedImage === removedItem.src) {
                setEquippedImage(null);
            }
        });
        adminSelectedEntries.clear();
        syncAllInventories();
        saveInventoriesToStorage();
        saveInventoryHistoryToStorage();
        saveCurrentInventoryState();
        refreshAdminImageViews();
        renderGalleryIndex();
        updateInventoryUI();
        updateTradeUI();
        updateGalleryChatUI();
        updateAdminDeleteSelectedButton();
        showSuccess(removedCount ? `Deleted ${removedCount} selected picture${removedCount === 1 ? '' : 's'}.` : 'No selected pictures were removed.');
    });
}

function pruneInventoryHistoryForItem(user, removedItem) {
    if (!user || !removedItem) return;
    inventoryHistory[user] = (inventoryHistory[user] || []).filter(historyItem => {
        if (!historyItem) return false;
        if (historyItem.src !== removedItem.src) return true;
        if (!removedItem.title) return false;
        return historyItem.title !== removedItem.title;
    });
    if (inventoryHistory[user] && !inventoryHistory[user].length) {
        delete inventoryHistory[user];
    }
}

function removeImageFromUserInventory(user, itemId) {
    if (!user || !itemId) return null;
    const entry = ensureInventoryEntry(user);
    const idx = entry.items.findIndex(item => item.id === itemId);
    if (idx === -1) return null;
    const [removedItem] = entry.items.splice(idx, 1);
    if (currentUser?.username === user) {
        inventory = entry.items;
    }
    pruneInventoryHistoryForItem(user, removedItem);
    removeDropFromPool(removedItem.src);
    return removedItem;
}

function refreshAdminImageViews() {
    renderAdminPictureIndex();
    renderAdminImageGUI();
}

function renderAdminImageGUI() {
    const container = document.getElementById('admin-image-gui');
    if (!container) return;
    container.innerHTML = '<h3>Image Viewer</h3>';
    const entries = [];
    if (window.allInventories) {
        Object.entries(window.allInventories).forEach(([user, items]) => {
            (items || []).forEach(item => {
                entries.push({ user, item });
            });
        });
    }
    if (!entries.length) {
        const emptyMessage = document.createElement('p');
        emptyMessage.textContent = 'No images currently stored.';
        emptyMessage.style = 'color:#1976d2;margin-top:0.5em;';
        container.appendChild(emptyMessage);
        return;
    }
    entries.sort((a, b) => a.user.localeCompare(b.user) || (a.item.rarity || '').localeCompare(b.item.rarity || ''));
    const grid = document.createElement('div');
    grid.style = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:0.75em;margin-top:0.75em;';
    entries.forEach(({ user, item }) => {
        ensureItemHasId(item);
        const displayTitle = item.title || item.name || 'Unnamed image';
        const rarityLabel = (item.rarity || 'unrated').toUpperCase();
        const card = document.createElement('div');
        card.style = 'border:1px solid rgba(25,118,210,0.3);border-radius:12px;padding:0.5em;background:#fff;display:flex;flex-direction:column;gap:0.5em;align-items:center;';
        const preview = document.createElement('img');
        preview.src = item.src;
        preview.alt = displayTitle;
        preview.style = 'width:100%;height:110px;object-fit:cover;border-radius:10px;border:1px solid rgba(25,118,210,0.4);';
        const info = document.createElement('div');
        info.style = 'text-align:center;font-size:0.85em;color:#0d47a1;';
        info.innerHTML = `<strong>${displayTitle}</strong><br>${user} · ${rarityLabel}`;
        const deleteBtn = document.createElement('button');
        deleteBtn.type = 'button';
        deleteBtn.textContent = 'Delete Image';
        deleteBtn.style = 'background:#d32f2f;color:#fff;border:none;border-radius:8px;padding:0.4em 0.75em;cursor:pointer;';
        deleteBtn.onclick = () => {
            showConfirm(`Delete ${displayTitle} from ${user}?`, () => {
                const success = deleteImageFromGui(user, item.id);
                if (success) {
                    showSuccess(`${displayTitle} removed from ${user}.`);
                } else {
                    showSuccess('Image already removed.');
                }
            });
        };
        card.appendChild(preview);
        card.appendChild(info);
        card.appendChild(deleteBtn);
        grid.appendChild(card);
    });
    container.appendChild(grid);
}

function deleteImageFromGui(user, itemId) {
    const removedItem = removeImageFromUserInventory(user, itemId);
    if (!removedItem) return false;
    if (currentUser?.username === user && equippedImage === removedItem.src) {
        setEquippedImage(null);
    }
    syncAllInventories();
    saveInventoriesToStorage();
    saveInventoryHistoryToStorage();
    saveCurrentInventoryState();
    refreshAdminImageViews();
    renderGalleryIndex();
    updateInventoryUI();
    updateTradeUI();
    updateGalleryChatUI();
    return true;
}

function deleteImageFromGame(url) {
    if (!url) return 0;
    removeDropFromPool(url);
    let removedCount = 0;
    Object.keys(inventoryEntries).forEach(user => {
        const entry = inventoryEntries[user];
        if (!entry || !Array.isArray(entry.items)) return;
        const before = entry.items.length;
        entry.items = entry.items.filter(item => {
            if (item.src === url) {
                removedCount++;
                return false;
            }
            return true;
        });
        if (entry.items.length !== before && currentUser?.username === user) {
            inventory = entry.items;
        }
    });
    Object.keys(inventoryHistory).forEach(user => {
        inventoryHistory[user] = (inventoryHistory[user] || []).filter(item => item.src !== url);
        if (!inventoryHistory[user].length) {
            delete inventoryHistory[user];
        }
    });
    inventory = inventory.filter(item => item.src !== url);
    if (equippedImage === url) {
        setEquippedImage(null);
    }
    syncAllInventories();
    saveInventoriesToStorage();
    saveInventoryHistoryToStorage();
    saveCurrentInventoryState();
    refreshAdminImageViews();
    renderGalleryIndex();
    updateInventoryUI();
    updateTradeUI();
    updateGalleryChatUI();
    return removedCount;
}

function clearAllPictures() {
    Object.keys(inventoryEntries).forEach(user => {
        inventoryEntries[user] = { items: [], equipped: null };
    });
    inventoryHistory = {};
    inventory = [];
    setEquippedImage(null);
    tradeRequests = [];
    adminSelectedEntries.clear();
    updateAdminDeleteSelectedButton();
    availableImageDrops = [];
    saveDropPoolToStorage();
    saveTradeRequests();
    syncAllInventories();
    saveInventoriesToStorage();
    saveInventoryHistoryToStorage();
    saveCurrentInventoryState();
    refreshAdminImageViews();
    renderGalleryIndex();
    updateInventoryUI();
    updateTradeUI();
    updateGalleryChatUI();
}

function createGalleryCard(item, label, options = {}) {
    const actualTitle = item.title || item.name || 'Untitled picture';
    const displayTitle = options.maskTitle ? '???' : actualTitle;
    const rarityLabel = item.rarity ? item.rarity.toUpperCase() : 'UNRATED';
    const card = document.createElement('div');
    card.className = 'bubble-index-card';
    const infoWrap = document.createElement('div');
    infoWrap.className = 'bubble-index-info';
    const titleWrap = document.createElement('div');
    titleWrap.className = 'bubble-index-title';
    titleWrap.innerHTML = `<strong>${displayTitle}</strong><small>${label} · ${rarityLabel}</small>`;
    const preview = document.createElement('img');
    preview.className = 'bubble-index-thumb';
    preview.src = item.src;
    preview.alt = displayTitle;
    infoWrap.appendChild(titleWrap);
    infoWrap.appendChild(preview);
    card.appendChild(infoWrap);
    return card;
}

function buildGallerySection(title, entries, emptyText) {
    const section = document.createElement('div');
    section.style = 'margin-bottom:1.25em;';
    const header = document.createElement('h4');
    header.textContent = title;
    section.appendChild(header);
    if (!entries.length) {
        const empty = document.createElement('p');
        empty.style = 'color:#1976d2;margin:0.25em 0 0;';
        empty.textContent = emptyText;
        section.appendChild(empty);
        return section;
    }
    const list = document.createElement('div');
    list.className = 'bubble-index-list';
    entries.forEach(entry => {
        list.appendChild(createGalleryCard(entry.item, entry.label, {
            maskTitle: entry.maskTitle
        }));
    });
    section.appendChild(list);
    return section;
}

function renderGalleryIndex() {
    const container = document.getElementById('gallery-index');
    if (!container) return;
    container.innerHTML = '';
    const username = currentUser?.username;
    if (username) {
        const userItems = (window.allInventories?.[username] || []);
        const personalEntries = userItems.map(item => ({ item, label: 'You', maskTitle: false }));
        container.appendChild(buildGallerySection('Your Collection', personalEntries, 'You have no pictures yet.'));
        const alreadyOwnedKeys = new Set(userItems.map(makeHistoryKey));
        const historyEntries = [];
        const seen = new Set();
        (inventoryHistory[username] || []).forEach(item => {
            const key = makeHistoryKey(item);
            if (alreadyOwnedKeys.has(key) || seen.has(key)) {
                return;
            }
            seen.add(key);
            historyEntries.push({ item, label: 'You (previously owned)', maskTitle: true });
        });
        container.appendChild(buildGallerySection('Previously Had', historyEntries, 'No previously owned pictures.'));
    } else {
        const message = document.createElement('p');
        message.style = 'color:#1976d2;margin-bottom:1em;';
        message.textContent = 'Login to see your personal collection and history.';
        container.appendChild(message);
    }
    const entries = [];
    if (window.allInventories) {
        Object.entries(window.allInventories).forEach(([user, items]) => {
            (items || []).forEach(item => entries.push({ user, item, label: user }));
        });
    }
    if (entries.length) {
        entries.forEach(entry => {
            entry.maskTitle = currentUser ? entry.user !== currentUser.username : true;
        });
        entries.sort((a, b) => a.label.localeCompare(b.label));
    }
    container.appendChild(buildGallerySection('Everyone’s Pictures', entries, 'No pictures yet.'));
}

function showAdminButton() {
    const adminBtn = document.getElementById('open-admin-btn');
    const modBtn = document.getElementById('open-moderator-btn');
    if (adminBtn) {
        adminBtn.style.display = currentUser?.isAdmin ? 'block' : 'none';
    }
    if (modBtn) {
        modBtn.style.display = isStaffMember(currentUser) ? 'block' : 'none';
    }
}

function updateInventoryUI() {
    const list = document.getElementById('inventory-list');
    list.innerHTML = '';
    inventory.forEach((img, idx) => {
        const div = document.createElement('div');
        div.style = 'border:2px solid #1976d2;padding:1em;border-radius:12px;text-align:center;background:#e3f2fd;';
        div.innerHTML = `<img src="${img.src}" alt="${img.rarity}" style="max-width:100px;max-height:100px;border-radius:8px;"><br><span style="font-weight:bold;">${img.rarity.toUpperCase()}</span><br>`;
        const eqBtn = document.createElement('button');
        eqBtn.textContent = equippedImage === img.src ? 'Unequip' : 'Equip';
        eqBtn.style = 'margin-top:0.5em;background:#1976d2;color:#fff;padding:0.3em 1em;border:none;border-radius:8px;cursor:pointer;';
        eqBtn.onclick = () => {
            const next = equippedImage === img.src ? null : img.src;
            setEquippedImage(next);
        };
        div.appendChild(eqBtn);
        list.appendChild(div);
    });
}

// Admin image upload
function saveDropPoolToStorage() {
    try {
        localStorage.setItem(DROP_POOL_KEY, JSON.stringify(availableImageDrops));
    } catch (err) {
        console.error('Failed to save drop pool', err);
    }
}

function loadDropPoolFromStorage() {
    try {
        const stored = localStorage.getItem(DROP_POOL_KEY);
        if (stored) {
            const parsed = JSON.parse(stored);
            if (Array.isArray(parsed)) {
                const sanitized = parsed
                    .map(entry => ensureItemHasId(entry))
                    .filter(entry => !isBlacklistedDrop(entry.src));
                availableImageDrops = sanitized;
                if (sanitized.length !== parsed.length) {
                    saveDropPoolToStorage();
                }
                return;
            }
        }
    } catch (err) {
        console.warn('Unable to load drop pool', err);
    }
    availableImageDrops = [];
}

function loadAnnouncementsFromStorage() {
    try {
        const stored = localStorage.getItem(ANNOUNCEMENT_KEY);
        const parsed = stored ? JSON.parse(stored) : [];
        if (Array.isArray(parsed)) {
            announcementMessages = parsed.filter(entry => entry && entry.message);
        } else {
            announcementMessages = [];
        }
    } catch (err) {
        console.warn('Unable to load announcement', err);
        announcementMessages = [];
    }
    announcementTimers.forEach(timer => clearTimeout(timer));
    announcementTimers.clear();
    announcementMessages.forEach(entry => scheduleAnnouncementRemoval(entry.id));
}

function saveAnnouncementsToStorage() {
    try {
        if (announcementMessages.length) {
            localStorage.setItem(ANNOUNCEMENT_KEY, JSON.stringify(announcementMessages));
        } else {
            localStorage.removeItem(ANNOUNCEMENT_KEY);
        }
    } catch (err) {
        console.error('Failed to save announcement', err);
    }
}

function updateAnnouncementBanner() {
    const banner = document.getElementById('announcement-banner');
    if (!banner) return;
    if (!announcementMessages.length) {
        banner.style.display = 'none';
        banner.innerHTML = '';
        return;
    }
    banner.innerHTML = '';
    announcementMessages.forEach(entry => {
        const item = document.createElement('div');
        item.textContent = entry.message;
        item.className = 'announcement-item';
        item.style.marginTop = '0.15em';
        banner.appendChild(item);
    });
    banner.style.display = 'flex';
}

function removeAnnouncementById(id) {
    announcementMessages = announcementMessages.filter(entry => entry.id !== id);
    announcementTimers.delete(id);
    saveAnnouncementsToStorage();
    updateAnnouncementBanner();
}

function scheduleAnnouncementRemoval(id) {
    if (!id) return;
    if (announcementTimers.has(id)) clearTimeout(announcementTimers.get(id));
    const timer = setTimeout(() => removeAnnouncementById(id), ANNOUNCEMENT_TIMEOUT);
    announcementTimers.set(id, timer);
}

function addAnnouncementMessage(message) {
    const trimmed = (message || '').trim();
    if (!trimmed) return false;
    const entry = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, message: trimmed };
    announcementMessages.push(entry);
    saveAnnouncementsToStorage();
    updateAnnouncementBanner();
    scheduleAnnouncementRemoval(entry.id);
    return true;
}

function clearAnnouncements() {
    announcementTimers.forEach(timer => clearTimeout(timer));
    announcementTimers.clear();
    announcementMessages = [];
    saveAnnouncementsToStorage();
    updateAnnouncementBanner();
}

function removeDropFromPool(src) {
    if (!src) return;
    availableImageDrops = availableImageDrops.filter(drop => drop.src !== src);
    saveDropPoolToStorage();
}

function addDropToPool(item) {
    if (!item || !item.src) return;
    const clone = ensureItemHasId({ ...item, chance: item.chance || 1 });
    if (isBlacklistedDrop(clone.src)) return;
    availableImageDrops = availableImageDrops.filter(drop => drop.src !== clone.src);
    availableImageDrops.push(clone);
    saveDropPoolToStorage();
}

function buildFallbackDropPool() {
    const seen = new Set();
    const fallback = [];
    if (!window.allInventories) return fallback;
    Object.entries(window.allInventories).forEach(([user, items]) => {
        (items || []).forEach(item => {
            if (!item || !item.src) return;
            const key = item.id || item.src;
            if (seen.has(key)) return;
            seen.add(key);
            if (!isBlacklistedDrop(item.src)) {
                fallback.push(ensureItemHasId({ ...item, chance: item.chance || 1 }));
            }
        });
    });
    return fallback;
}

function loadChatBansFromStorage() {
    try {
        const stored = localStorage.getItem(CHAT_BAN_KEY);
        const parsed = stored ? JSON.parse(stored) : {};
        if (parsed && typeof parsed === 'object') {
            chatBanExpiry = Object.entries(parsed).reduce((acc, [user, expiry]) => {
                if (expiry && Number.isFinite(expiry)) {
                    acc[user] = Number(expiry);
                }
                return acc;
            }, {});
        } else {
            chatBanExpiry = {};
        }
    } catch (err) {
        console.warn('Unable to load chat bans', err);
        chatBanExpiry = {};
    }
    saveChatBansToStorage();
}

function saveChatBansToStorage() {
    try {
        const copy = Object.fromEntries(Object.entries(chatBanExpiry).filter(([user, expires]) => {
            return expires && Number.isFinite(expires) && expires > Date.now();
        }));
        if (Object.keys(copy).length) {
            localStorage.setItem(CHAT_BAN_KEY, JSON.stringify(copy));
        } else {
            localStorage.removeItem(CHAT_BAN_KEY);
        }
    } catch (err) {
        console.error('Failed to save chat bans', err);
    }
}

function getChatBanRemainingSeconds(username) {
    if (!username) return 0;
    const expiry = chatBanExpiry[username];
    const now = Date.now();
    if (!expiry || expiry <= now) {
        if (expiry) {
            delete chatBanExpiry[username];
            saveChatBansToStorage();
        }
        return 0;
    }
    return Math.ceil((expiry - now) / 1000);
}

function isChatBanned(username) {
    return getChatBanRemainingSeconds(username) > 0;
}

function setChatBan(username, seconds) {
    if (!username) return;
    const safeSeconds = Number.isFinite(Number(seconds)) ? Math.max(1, Math.round(seconds)) : 60;
    chatBanExpiry[username] = Date.now() + safeSeconds * 1000;
    saveChatBansToStorage();
}

function clearChatBan(username) {
    if (!username) return;
    if (chatBanExpiry[username]) {
        delete chatBanExpiry[username];
        saveChatBansToStorage();
    }
}

function loadCooldownSetting() {
    try {
        const stored = localStorage.getItem(COOLDOWN_SETTING_KEY);
        const parsed = stored ? Number(stored) : NaN;
        if (Number.isFinite(parsed) && parsed >= 0) {
            setGlobalCooldownSeconds(Math.round(parsed), false);
            return;
        }
    } catch (err) {
        console.warn('Unable to load cooldown setting', err);
    }
    setGlobalCooldownSeconds(DEFAULT_COOLDOWN_SECONDS, false);
}

function saveCooldownSetting() {
    try {
        localStorage.setItem(COOLDOWN_SETTING_KEY, String(globalCooldownSeconds));
    } catch (err) {
        console.error('Failed to save cooldown setting', err);
    }
}

function setGlobalCooldownSeconds(seconds, persist = true) {
    const safe = Number.isFinite(Number(seconds)) ? Math.max(0, Math.round(seconds)) : DEFAULT_COOLDOWN_SECONDS;
    globalCooldownSeconds = safe;
    globalCooldownMs = safe * 1000;
    if (persist) {
        saveCooldownSetting();
    }
}

function updateCooldownInputValue() {
    const input = document.getElementById('admin-cooldown-seconds');
    if (input) {
        input.value = String(globalCooldownSeconds);
    }
}

function getRandomImage(luck = 1) {
    const drops = availableImageDrops.length ? availableImageDrops : buildFallbackDropPool();
    if (!drops.length) return null;
    const pool = drops.map(img => {
        const rarity = (img.rarity || '').toLowerCase();
        const multiplier = rarity === 'legendary' || rarity === 'unreal' ? luck : 1;
        const weight = (img.chance || 1) * multiplier;
        return { img, weight };
    }).filter(entry => entry.weight > 0);
    if (!pool.length) return null;
    const total = pool.reduce((sum, entry) => sum + entry.weight, 0);
    let rand = Math.random() * total;
    for (const entry of pool) {
        if (rand < entry.weight) return entry.img;
        rand -= entry.weight;
    }
    return pool[pool.length - 1].img;
}


let lastPickTime = 0;
function showRandomImage() {
    const now = Date.now();
    if (now - lastPickTime < globalCooldownMs) {
        const remaining = Math.ceil((globalCooldownMs - (now - lastPickTime)) / 1000);
        alert('Please wait ' + remaining + ' seconds before picking another image.');
        return;
    }
    lastPickTime = now;
    const img = getRandomImage();
    const imgElem = document.getElementById('selected-image');
    imgElem.src = img.src;
    imgElem.alt = img.rarity + ' image';
    document.getElementById('rarity-label').textContent = img.rarity.toUpperCase();

    const newItem = { src: img.src, rarity: img.rarity };
    const username = currentUser?.username;
    recordInventoryHistory(username, newItem);
    if (!inventory.some(i => i.src === img.src)) {
        inventory.push({ ...newItem });
    } else {
        const duplicate = inventory.find(i => i.src === img.src);
        duplicate.duplicate = (duplicate.duplicate || 1) + 1;
    }
    updateInventoryUI();
    document.getElementById('modal-title').textContent = 'You got:';
    document.getElementById('modal-image').src = img.src;
    document.getElementById('modal-image').alt = img.rarity + ' image';
    document.getElementById('modal-rarity').textContent = 'Rarity: ' + img.rarity.toUpperCase();
    document.getElementById('result-modal').style.display = 'flex';
}

function updateChatUI() {
    const chatBox = document.getElementById('chat-messages');
    if (!chatBox) return;
    chatBox.innerHTML = '';
    const messages = window.chatMessages || [];
    if (!messages.length) {
        chatBox.innerHTML = '<p style="color:#1976d2;">No messages yet.</p>';
        return;
    }
    messages.forEach(msg => {
        const div = document.createElement('div');
        div.style = 'padding:0.25em 0;border-bottom:1px solid rgba(25,118,210,0.2);';
        div.innerHTML = `<strong>${msg.user}</strong>: ${msg.text}`;
        chatBox.appendChild(div);
    });
    chatBox.scrollTop = chatBox.scrollHeight;
    updateGalleryChatUI();
}

function updatePrivateChatUI() {
    const privateBox = document.getElementById('private-chat-messages');
    if (!privateBox) return;
    privateBox.innerHTML = '';
    if (!currentUser || !currentPrivateChatUser) {
        privateBox.innerHTML = '<p style="color:#1976d2;">Select a user to start a private chat.</p>';
        return;
    }
    const chatKey = [currentUser.username, currentPrivateChatUser].sort().join('-');
    const messages = window.privateChats[chatKey] || [];
    if (!messages.length) {
        privateBox.innerHTML = '<p style="color:#1976d2;">No private messages yet.</p>';
        return;
    }
    messages.forEach(msg => {
        const div = document.createElement('div');
        div.style = 'padding:0.25em 0;border-bottom:1px solid rgba(25,118,210,0.2);';
        div.innerHTML = `<strong>${msg.user}</strong>: ${msg.text}`;
        privateBox.appendChild(div);
    });
    privateBox.scrollTop = privateBox.scrollHeight;
}

function updateGalleryChatUI() {
    const container = document.getElementById('gallery-chat-messages');
    const hint = document.getElementById('gallery-chat-hint');
    const input = document.getElementById('gallery-chat-input');
    if (!container) return;
    container.innerHTML = '';
    const messages = window.chatMessages || [];
    if (!messages.length) {
        container.innerHTML = '<p style="color:#1976d2;">No gallery notes yet.</p>';
    } else {
        messages.forEach(msg => {
            const div = document.createElement('div');
            div.style = 'padding:0.25em 0;border-bottom:1px solid rgba(25,118,210,0.2);';
            div.innerHTML = `<strong>${msg.user}</strong>: ${msg.text}`;
            container.appendChild(div);
        });
    }
    container.scrollTop = container.scrollHeight;
    const allowed = isStaffMember(currentUser);
    if (input) {
        input.disabled = !allowed;
        input.placeholder = allowed ? 'Staff message...' : 'Only staff can broadcast here';
    }
    if (hint) {
        hint.textContent = allowed ? 'Staff members can send gallery announcements.' : 'Only staff can post here.';
    }
}

function updateTradeUI() {
    const userSelect = document.getElementById('trade-user-select');
    const imageSelect = document.getElementById('trade-image-select');
    const usersList = document.getElementById('trade-users-list');
    const invList = document.getElementById('trade-inventory-list');
    const status = document.getElementById('trade-status');
    if (currentUser) {
        window.allInventories[currentUser.username] = [...inventory];
    }
    const otherUsers = users.filter(u => u.username !== currentUser?.username).map(u => u.username);
    if (userSelect) {
        userSelect.innerHTML = '';
        if (!otherUsers.length) {
            userSelect.innerHTML = '<option value="">No other users</option>';
            userSelect.disabled = true;
        } else {
            userSelect.disabled = false;
            otherUsers.forEach(name => {
                const opt = document.createElement('option');
                opt.value = name;
                opt.textContent = name;
                userSelect.appendChild(opt);
            });
        }
    }
    if (imageSelect) {
        imageSelect.innerHTML = '';
        if (!inventory.length) {
            const opt = document.createElement('option');
            opt.value = '';
            opt.textContent = 'No images to trade';
            imageSelect.appendChild(opt);
            imageSelect.disabled = true;
        } else {
            imageSelect.disabled = false;
            inventory.forEach((img, idx) => {
                const opt = document.createElement('option');
                opt.value = idx;
                opt.textContent = `${img.rarity.toUpperCase()} #${idx + 1}`;
                imageSelect.appendChild(opt);
            });
        }
    }
    if (usersList) {
        usersList.innerHTML = `<strong>Online:</strong> ${otherUsers.length ? otherUsers.join(', ') : 'Just you'}`;
    }
    if (invList) {
        invList.innerHTML = inventory.length ? `<strong>Your Inventory:</strong> ${inventory.length} item(s)` : '<strong>No inventory items</strong>';
    }
    if (status) {
        status.textContent = '';
    }
    renderTradeRequests();
}

function renderTradeRequests() {
    const container = document.getElementById('trade-requests-list');
    if (!container) return;
    container.innerHTML = '';
    if (!currentUser) {
        container.innerHTML = '<p style="color:#1976d2;margin:0;">Login to view trade requests.</p>';
        return;
    }
    const incoming = tradeRequests.filter(req => req.to === currentUser.username);
    const outgoing = tradeRequests.filter(req => req.from === currentUser.username);
    if (!incoming.length && !outgoing.length) {
        container.innerHTML = '<p style="color:#1976d2;margin:0;">No trade requests right now.</p>';
        return;
    }
    if (incoming.length) {
        const header = document.createElement('h4');
        header.textContent = 'Incoming Requests';
        header.style = 'margin:0 0 0.5em;color:#1976d2;';
        container.appendChild(header);
        incoming.forEach(req => renderIncomingRequest(container, req));
    }
    if (outgoing.length) {
        const header = document.createElement('h4');
        header.textContent = 'Outgoing Requests';
        header.style = 'margin:0 0 0.5em;color:#1976d2;';
        container.appendChild(header);
        outgoing.forEach(req => renderOutgoingRequest(container, req));
    }
}

function renderIncomingRequest(container, req) {
    const card = document.createElement('div');
    card.style = 'border:1px solid #1976d2;padding:0.75em;margin-bottom:0.75em;border-radius:8px;background:#f3f6ff;';
    const title = document.createElement('p');
    title.style = 'margin:0 0 0.5em;font-weight:bold;';
    title.innerHTML = `<span style="color:#1976d2;">${req.from}</span> is offering ${req.fromImg?.rarity?.toUpperCase() || 'an item'}.`;
    const select = document.createElement('select');
    select.style = 'width:100%;margin-bottom:0.5em;padding:0.4em;border-radius:6px;border:1px solid #1976d2;';
    select.innerHTML = '<option value="">Select your item</option>';
    inventory.forEach((item, idx) => {
        const opt = document.createElement('option');
        opt.value = idx;
        opt.textContent = `${item.rarity.toUpperCase()} #${idx + 1}`;
        select.appendChild(opt);
    });
    if (req.toSelectedIdx !== undefined) {
        select.value = req.toSelectedIdx;
    }
    const acceptBtn = document.createElement('button');
    acceptBtn.textContent = req.toAccepted ? 'Accepted' : 'Accept';
    acceptBtn.disabled = req.toAccepted || !select.value;
    acceptBtn.style = 'width:100%;background:#1976d2;color:#fff;border:none;border-radius:8px;padding:0.5em;margin-bottom:0.25em;cursor:pointer;';
    const declineBtn = document.createElement('button');
    declineBtn.textContent = 'Decline';
    declineBtn.style = 'width:100%;background:#d32f2f;color:#fff;border:none;border-radius:8px;padding:0.5em;cursor:pointer;';
    select.addEventListener('change', () => {
        req.toSelectedIdx = select.value;
        acceptBtn.disabled = req.toAccepted || !select.value;
    });
    acceptBtn.onclick = () => {
        const idx = parseInt(select.value, 10);
        if (Number.isNaN(idx) || !inventory[idx]) return;
        req.toSelectedIdx = idx;
        ensureItemHasId(inventory[idx]);
        req.toImg = ensureItemHasId({ ...inventory[idx] });
        req.toAccepted = true;
        saveTradeRequests();
        completeTradeIfReady(req);
    };
    declineBtn.onclick = () => {
        tradeRequests = tradeRequests.filter(r => r.id !== req.id);
        saveTradeRequests();
        renderTradeRequests();
    };
    card.appendChild(title);
    card.appendChild(select);
    card.appendChild(acceptBtn);
    card.appendChild(declineBtn);
    container.appendChild(card);
}

function renderOutgoingRequest(container, req) {
    const card = document.createElement('div');
    card.style = 'border:1px solid #1976d2;padding:0.75em;margin-bottom:0.75em;border-radius:8px;background:#e3f2fd;';
    const statusText = req.toAccepted ? 'Accepted and processing trade' : 'Waiting for response';
    card.innerHTML = `<p style="margin:0 0 0.5em;"><strong>To ${req.to}</strong>: ${req.fromImg?.rarity?.toUpperCase() || 'an item'}. <span style="color:#1976d2;">${statusText}</span></p>`;
    const cancelBtn = document.createElement('button');
    cancelBtn.textContent = 'Cancel Request';
    cancelBtn.style = 'background:#d32f2f;color:#fff;border:none;border-radius:8px;padding:0.5em;cursor:pointer;width:100%;';
    cancelBtn.onclick = () => {
        tradeRequests = tradeRequests.filter(r => r.id !== req.id);
        saveTradeRequests();
        renderTradeRequests();
    };
    card.appendChild(cancelBtn);
    container.appendChild(card);
}

function handleStorageEvent(event) {
    if (!event.key) return;
    if (event.key === INVENTORY_STORAGE_KEY) {
        loadInventoriesFromStorage();
        if (currentUser) {
            restoreInventoryForUser(currentUser);
            updateInventoryUI();
            updateTradeUI();
        }
    }
    if (event.key === TRADE_REQUESTS_KEY) {
        try {
            tradeRequests = event.newValue ? JSON.parse(event.newValue) : [];
        } catch (err) {
            tradeRequests = tradeRequests || [];
        }
        renderTradeRequests();
        updateTradeUI();
    }
    if (event.key === CHAT_STORAGE_KEY) {
        loadChatMessagesFromStorage();
        updateChatUI();
    }
}

window.addEventListener('storage', handleStorageEvent);




function showMainUI() {
    loginModal.style.display = 'none';
    document.body.style.overflow = '';
    showAdminButton();
    updateProfilePic();
}

// Save login state
function saveLogin() {
    if (!currentUser) return;
    try {
        localStorage.setItem(AUTH_STORAGE_KEYS.CURRENT_USER, JSON.stringify(currentUser));
    } catch (err) {
        console.error('Unable to save current user', err);
    }
}

function loadLogin() {
    const userStr = localStorage.getItem(AUTH_STORAGE_KEYS.CURRENT_USER);
    if (userStr) {
        const userObj = JSON.parse(userStr);
        const found = users.find(u => u.username === userObj.username && u.password === userObj.password);
        if (found) {
            currentUser = found;
            restoreInventoryForUser(found);
            showMainUI();
            return true;
        }
    }
    return false;
}

// Save users to localStorage after any change
function saveUsers() {
    try {
        localStorage.setItem(AUTH_STORAGE_KEYS.USERS, JSON.stringify(users));
    } catch (err) {
        console.error('Failed to persist users', err);
    }
}

function handleLoginSubmit(e) {
    e.preventDefault();
    const username = document.getElementById('login-username').value.trim();
    const password = document.getElementById('login-password').value;
    if (!username || !password) {
        loginError.textContent = 'Please enter both username and password.';
        loginError.style.display = 'block';
        return;
    }
    if (!Array.isArray(users)) {
        loginError.textContent = 'User database error. Please reload.';
        loginError.style.display = 'block';
        return;
    }
    const user = users.find(u => u.username === username && u.password === password);
    if (user) {
        currentUser = user;
        restoreInventoryForUser(user);
        saveLogin();
        showMainUI();
        showSuccess('Logged in successfully!');
        loginError.style.display = 'none';
    } else {
        loginError.textContent = 'Invalid username or password.';
        loginError.style.display = 'block';
    }
}

function handleRegisterSubmit(e) {
    e.preventDefault();
    const username = document.getElementById('register-username').value.trim();
    const password = document.getElementById('register-password').value;
    if (!username || !password) {
        registerError.textContent = 'Please enter both username and password.';
        registerError.style.display = 'block';
        return;
    }
    if (!Array.isArray(users)) {
        registerError.textContent = 'User database error. Please reload.';
        registerError.style.display = 'block';
        return;
    }
    if (users.some(u => u.username === username)) {
        registerError.textContent = 'Username already exists.';
        registerError.style.display = 'block';
        return;
    }
    users.push({ username, password, isAdmin: false });
    saveUsers();
    registerError.style.display = 'none';
    showSuccess('Account created! You can now log in.');
    document.getElementById('login-username').value = username;
    document.getElementById('login-password').value = '';
    document.getElementById('register-username').value = '';
    document.getElementById('register-password').value = '';
    document.getElementById('login-password').focus();
}

function initAuthForms() {
    loginModal = document.getElementById('login-modal');
    loginForm = document.getElementById('login-form');
    registerForm = document.getElementById('register-form');
    loginError = document.getElementById('loginError');
    registerError = document.getElementById('registerError');
    if (loginForm) {
        loginForm.addEventListener('submit', handleLoginSubmit);
    }
    if (registerForm) {
        registerForm.addEventListener('submit', handleRegisterSubmit);
    }
    ['login-username','login-password'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.addEventListener('input', () => { loginError.style.display = 'none'; });
    });
    ['register-username','register-password'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.addEventListener('input', () => { registerError.style.display = 'none'; });
    });
}

// Confirmation modal logic
function showConfirm(message, onYes) {
    document.getElementById('admin-confirm-title').textContent = 'Are you sure?';
    document.getElementById('admin-confirm-message').textContent = message;
    document.getElementById('admin-confirm-modal').style.display = 'flex';
    document.getElementById('admin-confirm-yes').onclick = function() {
        document.getElementById('admin-confirm-modal').style.display = 'none';
        onYes();
    };
    document.getElementById('admin-confirm-no').onclick = function() {
        document.getElementById('admin-confirm-modal').style.display = 'none';
    };
}

// Success modal logic
function showSuccess(message) {
    document.getElementById('success-title').textContent = 'Success!';
    document.getElementById('success-message').textContent = message;
    document.getElementById('success-modal').style.display = 'flex';
    document.getElementById('success-close').onclick = function() {
        document.getElementById('success-modal').style.display = 'none';
    };
}

// Admin panel logic

document.addEventListener('DOMContentLoaded', () => {
    initAuthForms();
    updateAnnouncementBanner();
    const announcementInput = document.getElementById('admin-announcement-input');
    if (announcementInput) {
        announcementInput.value = '';
    }
    updateCooldownInputValue();
    if (!loadLogin()) {
        if (loginModal) {
            loginModal.style.display = 'flex';
        }
        document.body.style.overflow = 'hidden';
    }

    document.getElementById('pick-image-btn')?.addEventListener('click', showRandomImage);

    const userLuck = {};
    const userClickTimers = {};

    function updateAdminClickerUI() {
        const luckUserSelect = document.getElementById('admin-luck-user');
        if (luckUserSelect) {
            luckUserSelect.innerHTML = '';
            users.forEach(u => {
                const opt = document.createElement('option');
                opt.value = u.username;
                opt.textContent = u.username;
                luckUserSelect.appendChild(opt);
            });
        }
        const skipUserSelect = document.getElementById('admin-skip-user');
        if (skipUserSelect) {
            skipUserSelect.innerHTML = '';
            users.forEach(u => {
                const opt = document.createElement('option');
                opt.value = u.username;
                opt.textContent = u.username;
                skipUserSelect.appendChild(opt);
            });
        }
        const spawnUserSelect = document.getElementById('admin-spawn-user');
        if (spawnUserSelect) {
            spawnUserSelect.innerHTML = '';
            users.forEach(u => {
                const opt = document.createElement('option');
                opt.value = u.username;
                opt.textContent = u.username;
                spawnUserSelect.appendChild(opt);
            });
        }
    }

    document.getElementById('open-admin-btn')?.addEventListener('click', () => {
        currentStaffMode = 'admin';
        updateAdminUI();
        updateAdminClickerUI();
        document.getElementById('admin-modal').style.display = 'flex';
    });
    document.getElementById('open-moderator-btn')?.addEventListener('click', () => {
        currentStaffMode = 'moderator';
        updateAdminUI();
        updateAdminClickerUI();
        document.getElementById('admin-modal').style.display = 'flex';
    });

    document.getElementById('admin-luck-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        const username = document.getElementById('admin-luck-user').value;
        const multiplier = Math.max(1, parseInt(document.getElementById('admin-luck-multiplier').value, 10) || 1);
        userLuck[username] = multiplier;
        alert('Luck set for ' + username + ' to ' + multiplier + 'x!');
        const actor = currentUser?.username || 'Staff';
        addAnnouncementMessage(`${actor} granted ${username} ${multiplier}x luck.`);
    });

    document.getElementById('admin-luck-everyone-btn')?.addEventListener('click', () => {
        const multiplier = Math.max(1, parseInt(document.getElementById('admin-luck-multiplier').value, 10) || 1);
        users.forEach(u => { userLuck[u.username] = multiplier; });
        showSuccess(`Luck set to ${multiplier}x for everyone.`);
        const actor = currentUser?.username || 'Staff';
        addAnnouncementMessage(`${actor} set luck to ${multiplier}x for everyone.`);
    });

    document.getElementById('admin-skip-timer-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        const username = document.getElementById('admin-skip-user').value;
        userClickTimers[username] = 0;
        alert('Click timer skipped for ' + username + '!');
        const actor = currentUser?.username || 'Staff';
        addAnnouncementMessage(`${actor} skipped ${username}'s timer.`);
    });

    document.getElementById('admin-skip-all-btn')?.addEventListener('click', () => {
        users.forEach(u => { userClickTimers[u.username] = 0; });
        alert('All click timers skipped!');
        const actor = currentUser?.username || 'Staff';
        addAnnouncementMessage(`${actor} cleared all timers.`);
    });

    document.getElementById('admin-cooldown-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        const input = document.getElementById('admin-cooldown-seconds');
        if (!input) return;
        const seconds = parseInt(input.value, 10);
        setGlobalCooldownSeconds(Number.isFinite(seconds) ? seconds : DEFAULT_COOLDOWN_SECONDS);
        updateCooldownInputValue();
        showSuccess(`Cooldown set to ${globalCooldownSeconds} second${globalCooldownSeconds === 1 ? '' : 's'}.`);
        const actor = currentUser?.username || 'Staff';
        addAnnouncementMessage(`${actor} set the clicker cooldown to ${globalCooldownSeconds}s.`);
    });

    document.getElementById('admin-set-3s-cooldown')?.addEventListener('click', () => {
        setGlobalCooldownSeconds(3);
        updateCooldownInputValue();
        showSuccess('Cooldown set to 3 seconds.');
        const actor = currentUser?.username || 'Staff';
        addAnnouncementMessage(`${actor} forced a 3s cooldown.`);
    });

    document.getElementById('admin-skip-cooldown-btn')?.addEventListener('click', () => {
        users.forEach(u => { userClickTimers[u.username] = 0; });
        showSuccess('Cooldown skipped for everyone.');
        const actor = currentUser?.username || 'Staff';
        addAnnouncementMessage(`${actor} skipped the clicker cooldown for everyone.`);
    });

    document.getElementById('clicker-btn')?.addEventListener('click', () => {
        if (!availableImageDrops.length) {
            document.getElementById('clicker-status').textContent = 'No images found right now.';
            return;
        }
        const now = Date.now();
        const username = currentUser ? currentUser.username : '';
        if (!userClickTimers[username]) userClickTimers[username] = 0;
        const elapsed = now - userClickTimers[username];
        if (elapsed < globalCooldownMs) {
            const remaining = Math.ceil(Math.max(globalCooldownMs - elapsed, 0) / 1000);
            document.getElementById('clicker-status').textContent = `Please wait ${remaining} seconds before clicking again.`;
            return;
        }
        userClickTimers[username] = now;
        const luckFactor = Math.max(1, userLuck[username] || 1);
        const img = getRandomImage(luckFactor);
        if (!img) {
            document.getElementById('clicker-status').textContent = 'No images found right now.';
            return;
        }
        const imageTitle = img.title || img.name || 'Untitled image';
        const earnedItem = ensureItemHasId({ src: img.src, rarity: img.rarity, title: imageTitle });
        inventory.push({ ...earnedItem });
        recordInventoryHistory(username, earnedItem);
        updateInventoryUI();
        updateProfilePic();
        saveCurrentInventoryState();
        document.getElementById('clicker-status').textContent = `You earned: ${img.rarity.toUpperCase()} · ${imageTitle}`;
        setTimeout(() => { document.getElementById('clicker-status').textContent = ''; }, 2000);
    });

    document.getElementById('logout-btn')?.addEventListener('click', () => {
        localStorage.removeItem(AUTH_STORAGE_KEYS.CURRENT_USER);
        location.reload();
    });

    document.getElementById('admin-upload-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        const fileInput = document.getElementById('admin-upload-file');
        const rarity = document.getElementById('admin-upload-rarity').value;
        const titleInput = document.getElementById('admin-upload-name');
        const title = titleInput?.value.trim() || 'Uploaded picture';
        if (fileInput.files && fileInput.files[0]) {
            const reader = new FileReader();
            reader.onload = function(evt) {
                const uploadedItem = ensureItemHasId({ src: evt.target.result, rarity, title });
                addDropToPool(uploadedItem);
                inventory.push({ ...uploadedItem });
                recordInventoryHistory(currentUser?.username, uploadedItem);
                updateInventoryUI();
                updateProfilePic();
                saveCurrentInventoryState();
                fileInput.value = '';
                document.getElementById('admin-upload-rarity').value = 'unreal';
                if (titleInput) {
                    titleInput.value = '';
                }
                refreshAdminImageViews();
            };
            reader.readAsDataURL(fileInput.files[0]);
        }
    });

    document.getElementById('admin-spawn-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        const target = document.getElementById('admin-spawn-user').value;
        const url = document.getElementById('admin-spawn-url').value.trim();
        const title = document.getElementById('admin-spawn-name').value.trim();
        const rarity = document.getElementById('admin-spawn-rarity').value;
        if (!target || !url || !title) {
            alert('Pick a user, add a URL, and give the picture a name before spawning.');
            return;
        }
        const entry = ensureInventoryEntry(target);
        const spawnedItem = ensureItemHasId({ src: url, rarity, title });
        addDropToPool(spawnedItem);
        entry.items.push({ ...spawnedItem });
        recordInventoryHistory(target, spawnedItem);
        if (currentUser?.username === target) {
            inventory = entry.items;
            updateInventoryUI();
        }
        syncAllInventories();
        saveInventoriesToStorage();
        refreshAdminImageViews();
        updateTradeUI();
        document.getElementById('admin-spawn-url').value = '';
        document.getElementById('admin-spawn-name').value = '';
        document.getElementById('admin-spawn-rarity').value = 'unreal';
        showSuccess(`Spawned ${title} for ${target}.`);
    });

    document.getElementById('admin-delete-image-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        const url = document.getElementById('admin-delete-image-url').value.trim();
        if (!url) {
            alert('Provide a valid image URL to delete.');
            return;
        }
        const removed = deleteImageFromGame(url);
        document.getElementById('admin-delete-image-url').value = '';
        showSuccess(removed ? `Removed ${removed} used reference(s).` : 'No matching images found.');
    });

    document.getElementById('admin-announcement-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        const input = document.getElementById('admin-announcement-input');
        const message = input?.value || '';
        const trimmed = message.trim();
        if (!trimmed) {
            clearAnnouncements();
            showSuccess('Announcements cleared.');
            return;
        }
        addAnnouncementMessage(trimmed);
        if (input) {
            input.value = '';
        }
        showSuccess('Announcement published.');
    });

    document.getElementById('admin-delete-all-btn')?.addEventListener('click', () => {
        if (currentUser?.username !== 'rrkaturi1') {
            alert('Only rrkaturi1 can purge every picture.');
            return;
        }
        showConfirm('Delete every picture stored in the game? This cannot be undone.', () => {
            clearAllPictures();
            showSuccess('Every picture has been removed from every collection.');
        });
    });

    document.getElementById('add-image-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        const url = document.getElementById('new-image-url').value;
        const fileInput = document.getElementById('new-image-file');
        const rarity = document.getElementById('new-image-rarity').value;
        if (fileInput.files && fileInput.files[0]) {
            const reader = new FileReader();
            reader.onload = function(evt) {
                const added = ensureItemHasId({ src: evt.target.result, rarity });
                addDropToPool(added);
                inventory.push({ ...added });
                recordInventoryHistory(currentUser?.username, added);
                updateInventoryUI();
                saveCurrentInventoryState();
                document.getElementById('new-image-url').value = '';
                fileInput.value = '';
                document.getElementById('new-image-rarity').value = 'unreal';
            };
            reader.readAsDataURL(fileInput.files[0]);
            return;
        }
        if (url && rarity) {
            const added = ensureItemHasId({ src: url, rarity });
            addDropToPool(added);
            inventory.push({ ...added });
            recordInventoryHistory(currentUser?.username, added);
            updateInventoryUI();
            saveCurrentInventoryState();
            document.getElementById('new-image-url').value = '';
            document.getElementById('new-image-rarity').value = 'unreal';
        }
    });

    document.getElementById('open-inventory-btn')?.addEventListener('click', () => {
        updateInventoryUI();
        document.getElementById('inventory-modal').style.display = 'flex';
    });

    document.getElementById('open-gallery-btn')?.addEventListener('click', () => {
        renderGalleryIndex();
        updateGalleryChatUI();
        document.getElementById('gallery-modal').style.display = 'flex';
    });

    document.getElementById('gallery-chat-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        if (!isStaffMember(currentUser)) {
            alert('Only staff can send gallery chat messages.');
            return;
        }
        if (currentUser && isChatBanned(currentUser.username)) {
            const remaining = getChatBanRemainingSeconds(currentUser.username);
            alert(`If you spam you can get muted from owner.${remaining ? ` Wait ${remaining}s.` : ''}`);
            return;
        }
        const input = document.getElementById('gallery-chat-input');
        if (!input || !input.value.trim()) return;
        window.chatMessages.push({ user: currentUser.username, text: input.value.trim() });
        input.value = '';
        saveChatMessagesToStorage();
        updateChatUI();
    });

    document.getElementById('open-private-chat-btn')?.addEventListener('click', () => {
        updatePrivateChatSelectUI();
        document.getElementById('private-chat-modal').style.display = 'flex';
    });

    document.getElementById('private-chat-select-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        currentPrivateChatUser = document.getElementById('private-chat-user-select').value;
        updatePrivateChatUI();
    });

    document.getElementById('private-chat-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        const input = document.getElementById('private-chat-input');
        if (input.value.trim() && currentPrivateChatUser) {
            const chatKey = [currentUser.username, currentPrivateChatUser].sort().join('-');
            window.privateChats[chatKey] = window.privateChats[chatKey] || [];
            window.privateChats[chatKey].push({ user: currentUser.username, text: input.value.trim() });
            input.value = '';
            updatePrivateChatUI();
        }
    });

    document.getElementById('open-chat-btn')?.addEventListener('click', () => {
        updateChatUI();
        const galleryModal = document.getElementById('gallery-modal');
        if (galleryModal) {
            galleryModal.style.display = 'none';
        }
        document.getElementById('chat-modal').style.display = 'flex';
    });

    document.getElementById('chat-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        const input = document.getElementById('chat-input');
        const username = currentUser?.username;
        if (!username) {
            showSuccess('Log in to send messages.');
            return;
        }
        if (isChatBanned(username)) {
            const remaining = getChatBanRemainingSeconds(username);
            alert(`If you spam you can get muted from owner.${remaining ? ` Wait ${remaining}s.` : ''}`);
            return;
        }
        if (input.value.trim()) {
            window.chatMessages.push({ user: username, text: input.value.trim() });
            input.value = '';
            updateChatUI();
            saveChatMessagesToStorage();
        }
    });

    document.getElementById('open-trade-btn')?.addEventListener('click', () => {
        updateTradeUI();
        document.getElementById('trade-modal').style.display = 'flex';
    });

    document.getElementById('trade-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        if (!currentUser) {
            showSuccess('Please log in to send trade requests.');
            return;
        }
        const targetUser = document.getElementById('trade-user-select').value;
        const imgIdx = parseInt(document.getElementById('trade-image-select').value, 10);
        if (!targetUser || Number.isNaN(imgIdx) || !inventory[imgIdx]) {
            showSuccess('Select a valid recipient and item.');
            return;
        }
        if (targetUser === currentUser.username) {
            showSuccess('You cannot trade with yourself.');
            return;
        }
        ensureItemHasId(inventory[imgIdx]);
        const offeredItem = ensureItemHasId({ ...inventory[imgIdx] });
        const request = {
            id: `${Date.now()}-${Math.random().toString(36).slice(2,6)}`,
            from: currentUser.username,
            to: targetUser,
            fromImg: offeredItem,
            toImg: null,
            fromAccepted: true,
            toAccepted: false
        };
        tradeRequests.push(request);
        saveTradeRequests();
        showSuccess(`Trade request sent to ${targetUser}.`);
        renderTradeRequests();
        updateTradeUI();
    });

    updateChatUI();
    updatePrivateChatUI();
    updateTradeUI();
});
