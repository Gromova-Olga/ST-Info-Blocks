// core/StateManager.js — ST-Info-Blocks (unified)

import { extension_settings } from '../../../../extensions.js';
import { saveSettingsDebounced } from '../../../../../script.js';
import { extensionName, defaultSettings, quickLauncherIcons } from '../constants/DefaultSettings.js';

const folderCollections = Object.keys(defaultSettings.folders);
const settingsListeners = new Set();

export function normalizeFolderName(value) {
    const name = typeof value === 'string' ? value.trim() : '';
    return name === '—' || name.toLowerCase() === 'без папки' ? '' : name;
}

function collectFolderNames(items, storedNames) {
    const names = Array.isArray(storedNames) ? storedNames : [];
    return [...new Set([...names, ...items.map(item => item?.folder)].map(normalizeFolderName).filter(Boolean))];
}

function restoreFolders(settings, storedFolders) {
    return Object.fromEntries(folderCollections.map(collection => [
        collection, collectFolderNames(settings[collection], storedFolders?.[collection]),
    ]));
}

export function getSettings() {
    if (!extension_settings[extensionName]) {
        extension_settings[extensionName] = structuredClone(defaultSettings);
    }
    const s = extension_settings[extensionName];
    if (!s.infoBlocks)   s.infoBlocks   = [];
    if (!s.imageBlocks)  s.imageBlocks  = [];
    if (!s.characters)   s.characters   = [];
    if (!s.environments) s.environments = [];
    if (!folderCollections.every(collection => Array.isArray(s.folders?.[collection]))) {
        s.folders = restoreFolders(s, s.folders);
    }
    if (!s.display)      s.display      = { ...defaultSettings.display };
    s.display.theme ??= defaultSettings.display.theme;
    s.display.quickPanelTheme ??= defaultSettings.display.quickPanelTheme;
    return s;
}

export function getDisplayTheme() {
    const { theme } = getSettings().display;
    return theme === 'light' || theme === 'sillytavern' ? theme : 'dark';
}

export function getQuickLauncherSettings() {
    const { quickPanelEnabled, quickLauncher } = getSettings().display;
    const defaults = defaultSettings.display.quickLauncher;
    return {
        enabled: quickPanelEnabled !== false,
        opacity: Number.isFinite(quickLauncher?.opacity) ? Math.max(20, Math.min(100, quickLauncher.opacity)) : defaults.opacity,
        size: Number.isFinite(quickLauncher?.size) ? Math.max(32, Math.min(84, quickLauncher.size)) : defaults.size,
        icon: Object.hasOwn(quickLauncherIcons, quickLauncher?.icon) ? quickLauncher.icon : defaults.icon,
        color: /^#[0-9a-f]{6}$/i.test(quickLauncher?.color) ? quickLauncher.color : defaults.color,
    };
}

export function saveSettings() {
    saveSettingsDebounced();
    for (const listener of settingsListeners) listener();
}

export function onSettingsChange(listener) {
    settingsListeners.add(listener);
    return () => settingsListeners.delete(listener);
}

export function generateId(prefix = 'sib') {
    return `${prefix}-` + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
}

export function getFolderNames(collection) {
    if (!folderCollections.includes(collection)) return [];
    const settings = getSettings();
    return collectFolderNames(settings[collection], settings.folders[collection]);
}

export function getFolderLayout(collection) {
    const settings = getSettings();
    const items = settings[collection];
    const folderNames = getFolderNames(collection).sort((a, b) => a.localeCompare(b, 'ru'));
    const groups = new Map([...folderNames, ''].map(folder => [folder, []]));
    for (const item of items) groups.get(normalizeFolderName(item.folder)).push(item);
    return { items, folderNames, groups };
}

function rememberFolder(settings, collection, value) {
    const name = normalizeFolderName(value);
    const folders = settings.folders[collection];
    if (!name || folders.includes(name)) return false;
    folders.push(name);
    return true;
}

export function addFolder(collection, name) {
    name = normalizeFolderName(name);
    if (!name || !folderCollections.includes(collection) || getFolderNames(collection).includes(name)) return false;
    rememberFolder(getSettings(), collection, name);
    saveSettings();
    return true;
}

function addItem(collection, data) {
    const settings = getSettings();
    rememberFolder(settings, collection, data.folder);
    settings[collection].push(data);
    saveSettings();
}

function updateItem(collection, id, patch) {
    const settings = getSettings();
    const items = settings[collection];
    const index = items.findIndex(item => item.id === id);
    if (index === -1) return false;
    if (Object.hasOwn(patch, 'folder')) {
        rememberFolder(settings, collection, items[index].folder);
        rememberFolder(settings, collection, patch.folder);
    }
    items[index] = { ...items[index], ...patch };
    saveSettings();
    return true;
}

export function moveCollectionItem(collection, id, { folder, anchorId, after = false }) {
    if (!folderCollections.includes(collection)) return false;
    const settings = getSettings();
    const items = settings[collection];
    const item = items.find(entry => entry.id === id);
    if (!item) return false;

    folder = normalizeFolderName(folder);
    const previousFolder = normalizeFolderName(item.folder);
    const anchor = anchorId === undefined ? undefined : items.find(entry => entry.id === anchorId);
    if (anchorId !== undefined && (!anchor || anchor === item || normalizeFolderName(anchor.folder) !== folder)) return false;
    if (previousFolder === folder) {
        if (!anchor) return false;
        const siblings = items.filter(entry => normalizeFolderName(entry.folder) === folder);
        if (siblings[siblings.indexOf(item) + (after ? -1 : 1)] === anchor) return false;
    }

    rememberFolder(settings, collection, previousFolder);
    rememberFolder(settings, collection, folder);
    const ordered = items.filter(entry => entry !== item);
    const index = anchor ? ordered.indexOf(anchor) + Number(after) : ordered.length;
    const moved = previousFolder === folder ? item : { ...item, folder };
    ordered.splice(index, 0, moved);
    settings[collection] = ordered;
    saveSettings();
    return true;
}

// ── Инфоблоки ────────────────────────────────────────────────

export function getInfoBlocks() { return getSettings().infoBlocks || []; }
export function getInfoBlockById(id) { return getInfoBlocks().find(b => b.id === id) || null; }
export function addInfoBlock(data) { addItem('infoBlocks', data); }
export function updateInfoBlock(id, patch) { return updateItem('infoBlocks', id, patch); }
export function removeInfoBlock(id) {
    const s = getSettings();
    s.infoBlocks = s.infoBlocks.filter(b => b.id !== id);
    saveSettings();
}
export function toggleInfoBlock(id) {
    const b = getInfoBlockById(id);
    if (b) updateInfoBlock(id, { enabled: !b.enabled });
}
export function getEnabledInfoBlocks() { return getInfoBlocks().filter(b => b.enabled); }

// ── Блоки картинок ───────────────────────────────────────────

export function getImageBlocks() { return getSettings().imageBlocks || []; }
export function getImageBlockById(id) { return getImageBlocks().find(b => b.id === id) || null; }
export function addImageBlock(data) { addItem('imageBlocks', data); }
export function updateImageBlock(id, patch) { return updateItem('imageBlocks', id, patch); }
export function removeImageBlock(id) {
    const s = getSettings();
    s.imageBlocks = s.imageBlocks.filter(b => b.id !== id);
    saveSettings();
}
export function toggleImageBlock(id) {
    const b = getImageBlockById(id);
    if (b) updateImageBlock(id, { enabled: !b.enabled });
}
export function getEnabledImageBlocks() { return getImageBlocks().filter(b => b.enabled); }

// ── Персонажи и Аутфиты ──────────────────────────────────────

export function getCharacters() { return getSettings().characters || []; }
export function getCharacterById(id) { return getCharacters().find(c => c.id === id) || null; }
export function addCharacter(data) { addItem('characters', data); }
export function updateCharacter(id, patch) { return updateItem('characters', id, patch); }
export function removeCharacter(id) {
    const s = getSettings();
    s.characters = s.characters.filter(c => c.id !== id);
    s.imageBlocks.forEach(b => {
        if (b.characterIds) b.characterIds = b.characterIds.filter(cid => cid !== id);
    });
    saveSettings();
}

export function buildCharactersString(characterIds) {
    if (!characterIds || !characterIds.length) return '(no characters specified)';
    const chars = getCharacters().filter(c => characterIds.includes(c.id));
    if (!chars.length) return '(no characters found)';
    return chars.map(c => {
        const parts = [`Name: ${c.name}`];
        if (c.appearance?.trim()) parts.push(`Appearance: ${c.appearance}`);
        
        // Обработка активного аутфита
        let activeOutfitVal = c.outfit || ''; // legacy fallback
        if (c.outfits && c.outfits.length > 0) {
            const active = c.outfits.find(o => o.id === c.activeOutfitId) || c.outfits[0];
            activeOutfitVal = active.value;
        }
        if (activeOutfitVal?.trim()) parts.push(`Outfit: ${activeOutfitVal}`);
        
        return parts.join(', ');
    }).join('\n');
}

// ── Окружение (Environments) ─────────────────────────────────

export function getEnvironments() { return getSettings().environments || []; }
export function getEnvironmentById(id) { return getEnvironments().find(e => e.id === id) || null; }
export function addEnvironment(data) { addItem('environments', data); }
export function updateEnvironment(id, patch) { return updateItem('environments', id, patch); }
export function removeEnvironment(id) {
    const s = getSettings();
    s.environments = s.environments.filter(e => e.id !== id);
    s.imageBlocks.forEach(b => {
        if (b.environmentIds) b.environmentIds = b.environmentIds.filter(eid => eid !== id);
    });
    saveSettings();
}

export function buildEnvironmentsString(environmentIds) {
    if (!environmentIds || !environmentIds.length) return '';
    const envs = getEnvironments().filter(e => environmentIds.includes(e.id));
    if (!envs.length) return '';
    return envs.map(e => `${e.name}: ${e.description || ''}`).join('\n');
}

// ── Экспорт и Импорт ─────────────────────────────────────────

export function exportData() {
    const data = getSettings();
    // Превращаем настройки в красивый JSON с отступами
    const dataStr = JSON.stringify(data, null, 2);
    
    // Создаем виртуальный файл
    const blob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    
    // Эмулируем клик по ссылке для скачивания
    const a = document.createElement('a');
    a.href = url;
    a.download = `ST-Info-Blocks-Backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    
    // Убираем за собой
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toastr.success('Настройки успешно экспортированы!', 'ST-Info-Blocks');
}

export async function importData(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        
        reader.onload = (e) => {
            try {
                const parsed = JSON.parse(e.target.result);
                if (typeof parsed !== 'object' || !parsed) {
                    throw new Error('Неверный формат файла');
                }
                
                const s = getSettings();
                const importedCollections = {};
                for (const collection of folderCollections) {
                    const items = parsed[collection] ?? [];
                    if (!Array.isArray(items)) throw new Error('Неверный формат коллекции');
                    importedCollections[collection] = items;
                }
                const folders = restoreFolders(importedCollections, parsed.folders);

                // Аккуратно переносим данные из файла в текущий стейт
                Object.assign(s, importedCollections, { folders });
                if (parsed.display) {
                    s.display = { ...s.display, ...parsed.display };
                }
                
                saveSettings();
                toastr.success('Настройки загружены! Страница перезагрузится через пару секунд...', 'ST-Info-Blocks');
                resolve();
            } catch (err) {
                toastr.error('Ошибка импорта: ' + err.message, 'ST-Info-Blocks');
                reject(err);
            }
        };
        
        reader.readAsText(file);
    });
}
