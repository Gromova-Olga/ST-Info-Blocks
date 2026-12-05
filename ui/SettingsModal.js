// ui/SettingsModal.js — ST-Info-Blocks (unified)

import {
    getInfoBlockById, addInfoBlock, updateInfoBlock, removeInfoBlock, toggleInfoBlock,
    getImageBlockById, addImageBlock, updateImageBlock, removeImageBlock, toggleImageBlock,
    getCharacterById, addCharacter, updateCharacter, removeCharacter,
    getEnvironmentById, addEnvironment, updateEnvironment, removeEnvironment,
    getSettings, saveSettings, generateId, getDisplayTheme, getQuickLauncherSettings,
    getFolderLayout, addFolder, normalizeFolderName, moveCollectionItem,
    exportData, importData
} from '../core/StateManager.js';
import { createCardDragController } from './CardDragController.js';
import { createModalWindowController, mobileWindow } from './ModalWindowController.js';
import { quickLauncherIcons } from '../constants/DefaultSettings.js';

let activeTab = 'info';
let foldersCollapsed = mobileWindow.matches;
let modalOpener;
let cardDrag;
let modalWindow;

const collections = {
    info: { label: 'Инфоблоки', icon: 'layer-group', storage: 'infoBlocks', list: 'sib-info-block-list', open: openInfoEditor, toggle: toggleInfoBlock, empty: 'Нет инфоблоков' },
    image: { label: 'Картинки', icon: 'image', storage: 'imageBlocks', list: 'sib-image-block-list', open: openImageEditor, toggle: toggleImageBlock, empty: 'Нет профилей картинок' },
    char: { label: 'Персонажи', icon: 'users', storage: 'characters', list: 'sib-char-list', open: openCharEditor, empty: 'Нет персонажей' },
    env: { label: 'Окружение', icon: 'map', storage: 'environments', list: 'sib-env-list', open: openEnvEditor, empty: 'Нет локаций' },
};
const navigation = Object.fromEntries(Object.keys(collections).map(tab => [tab, { folder: null, editing: false, editorVisible: false }]));
const tabs = { ...collections, global: { label: 'Настройки', icon: 'cog' } };

function icon(name) {
    return `<i class="fa-solid fa-${name}" aria-hidden="true"></i>`;
}

// State для аутфитов внутри модалки редактора персонажа
let currentOutfits = [];
let currentActiveOutfitId = null;

export function initSettingsModal() {
    if ($('#sib-modal-overlay').length) return;
    $('body').append(buildModalHTML());
    $('#sib-modal button').not('[type]').attr('type', 'button');
    modalWindow = createModalWindowController(document.getElementById('sib-modal'));
    cardDrag = createCardDragController(document.getElementById('sib-modal-overlay'), {
        onStart: showDragFolders,
        onEnd: () => $('#sib-drag-folders').prop('hidden', true).empty(),
        onDrop: dropCard,
    });
    bindModalEvents();
    loadGlobalForm();
    applyTheme();
}

export function openSettingsModal() {
    initSettingsModal();
    if ($('#sib-modal-overlay').prop('hidden')) modalOpener = document.activeElement;
    applyTheme();
    switchTab(activeTab);
    $('#sib-modal-overlay').prop('hidden', false);
    modalWindow.sync();
    $('#sib-tabs [aria-selected="true"]').trigger('focus');
}

export function closeSettingsModal() {
    cardDrag?.cancel();
    modalWindow?.finish();
    $('#sib-modal-overlay').prop('hidden', true);
    modalOpener?.focus();
}

function buildModalHTML() {
    return `
<div id="sib-modal-overlay" hidden>
    <div id="sib-modal" role="dialog" aria-modal="true" aria-labelledby="sib-modal-title">

        <div id="sib-modal-header">
            <span id="sib-modal-title">${icon('layer-group')} ST Info Blocks</span>
            <button id="sib-modal-close" class="sib-btn-icon" aria-label="Закрыть" title="Закрыть">${icon('xmark')}</button>
        </div>

        <div id="sib-tabs" role="tablist" aria-label="Разделы ST Info Blocks">
            ${Object.entries(tabs).map(([id, tab]) => `
                <button id="sib-nav-${id}" class="sib-tab" role="tab" data-tab="${id}" aria-controls="sib-tab-${id}">
                    ${icon(tab.icon)} <span>${tab.label}</span>
                </button>`).join('')}
        </div>

        <div id="sib-workspace">
        <div id="sib-drag-folders" hidden aria-hidden="true"></div>
        <aside id="sib-sidebar" aria-label="Папки">
            <button id="sib-folder-toggle" class="sib-btn-icon" aria-controls="sib-sidebar-content">
                ${icon('folder-tree')} <span>Папки</span>
            </button>
            <div id="sib-sidebar-content">
                <button id="sib-folder-add" class="sib-btn sib-btn-ghost" aria-controls="sib-folder-create" aria-expanded="false">${icon('plus')} Папка</button>
                <form id="sib-folder-create" hidden>
                    <input type="text" id="sib-folder-name" aria-label="Название папки" placeholder="Название папки" required />
                    <div class="sib-folder-create-actions">
                        <button type="submit" class="sib-btn sib-btn-primary">Создать</button>
                        <button id="sib-folder-cancel" class="sib-btn-icon" aria-label="Отменить создание папки" title="Отмена">${icon('xmark')}</button>
                    </div>
                    <div id="sib-folder-error" role="status"></div>
                </form>
                <nav id="sib-folders" aria-label="Фильтр по папкам"></nav>
            </div>
        </aside>
        <div id="sib-main">

        <!-- ВКЛ. ИНФОБЛОКИ -->
        <section id="sib-tab-info" class="sib-tab-panel" role="tabpanel" aria-labelledby="sib-nav-info" hidden>
            <div id="sib-view-info-list" class="sib-view">
                <div id="sib-info-block-list" class="sib-block-list-scroll"></div>
                <div class="sib-list-footer">
                    <button id="sib-info-btn-add" class="sib-btn sib-btn-primary">${icon('plus')} Добавить блок</button>
                </div>
            </div>

            <div id="sib-view-info-editor" class="sib-view" style="display:none;">
                <div id="sib-info-editor-form" class="sib-editor-form">
                    <div class="sib-field">
                        <label for="sib-info-ed-name">Название блока</label>
                        <input type="text" id="sib-info-ed-name" placeholder="Мой блок" />
                    </div>
                    <div class="sib-field">
                        <label for="sib-info-ed-folder">Папка (категория)</label>
                        <input type="text" id="sib-info-ed-folder" placeholder="Например: Выживание" list="sib-info-folder-list" />
                        <datalist id="sib-info-folder-list"></datalist>
                    </div>
                    <div class="sib-field">
                        <label for="sib-info-ed-profile">Профиль подключения ST</label>
                        <select id="sib-info-ed-profile"><option value="">— выберите профиль —</option></select>
                    </div>
                    <div class="sib-field">
                        <label for="sib-info-ed-group">ID группы (опционально)</label>
                        <input type="text" id="sib-info-ed-group" placeholder="Блоки с одинаковым ID идут одним запросом" />
                    </div>
                    <div class="sib-field-row">
                        <div class="sib-field"><label for="sib-info-ed-temperature">Температура</label><input type="number" id="sib-info-ed-temperature" min="0" max="2" step="0.05" value="0.7" /></div>
                        <div class="sib-field"><label for="sib-info-ed-maxtokens">Макс. токены</label><input type="number" id="sib-info-ed-maxtokens" min="100" max="8000" step="100" value="800" /></div>
                        <div class="sib-field"><label for="sib-info-ed-context">Контекст (сообщ.)</label><input type="number" id="sib-info-ed-context" min="1" max="30" step="1" value="6" /></div>
                    </div>
                    <div class="sib-field sib-field-check">
                        <label><input type="checkbox" id="sib-info-ed-swipe" /> Запускать при свайпе</label>
                    </div>
                    <div class="sib-field sib-field-prompt">
                        <label for="sib-info-ed-prompt">Промпт + HTML-шаблон</label>
                        <textarea id="sib-info-ed-prompt" rows="12"></textarea>
                    </div>
                </div>
                <div class="sib-editor-footer">
                    <button id="sib-info-btn-back" class="sib-btn sib-btn-ghost">${icon('arrow-left')} Отмена</button>
                    <div class="sib-editor-footer-right">
                        <button id="sib-info-btn-delete" class="sib-btn sib-btn-danger">Удалить</button>
                        <button id="sib-info-btn-save" class="sib-btn sib-btn-primary">Сохранить</button>
                    </div>
                </div>
            </div>
        </section>

        <!-- ВКЛ. КАРТИНКИ -->
        <section id="sib-tab-image" class="sib-tab-panel" role="tabpanel" aria-labelledby="sib-nav-image" hidden>

            <!-- Список image-блоков -->
            <div id="sib-view-image-list" class="sib-view">
                <div id="sib-image-block-list" class="sib-block-list-scroll"></div>
                <div class="sib-list-footer">
                    <button id="sib-image-btn-add" class="sib-btn sib-btn-primary">${icon('plus')} Добавить профиль</button>
                </div>
            </div>

            <!-- Редактор image-блока -->
            <div id="sib-view-image-editor" class="sib-view" style="display:none;">
                <div id="sib-image-editor-form" class="sib-editor-form">
                    <div class="sib-field"><label for="sib-img-ed-name">Название профиля</label><input type="text" id="sib-img-ed-name" /></div>
                    <div class="sib-field">
                        <label for="sib-img-ed-folder">Папка (категория)</label>
                        <input type="text" id="sib-img-ed-folder" placeholder="Например: Иллюстрации" list="sib-image-folder-list" />
                        <datalist id="sib-image-folder-list"></datalist>
                    </div>
                    <div class="sib-field">
                        <label for="sib-img-ed-profile">Профиль подключения ST</label>
                        <select id="sib-img-ed-profile"><option value="">— выберите профиль —</option></select>
                    </div>
                    <div class="sib-field">
                        <label for="sib-img-ed-mode">Режим</label>
                        <select id="sib-img-ed-mode">
                            <option value="request">Request — отдельный запрос после ответа</option>
                            <option value="inject">Inject — вставить в системный промт перед генерацией</option>
                        </select>
                    </div>
                    <div class="sib-field-row">
                        <div class="sib-field"><label for="sib-img-ed-temperature">Температура</label><input type="number" id="sib-img-ed-temperature" value="0.7" /></div>
                        <div class="sib-field"><label for="sib-img-ed-maxtokens">Макс. токены</label><input type="number" id="sib-img-ed-maxtokens" value="400" /></div>
                        <div class="sib-field"><label for="sib-img-ed-context">Контекст</label><input type="number" id="sib-img-ed-context" value="6" /></div>
                    </div>
                    <div class="sib-field sib-field-check">
                        <label><input type="checkbox" id="sib-img-ed-swipe" /> Запускать при свайпе</label>
                    </div>
                    
                    <!-- Пикеры для инжектов -->
                    <div class="sib-field">
                        <label>Персонажи в сцене</label>
                        <div id="sib-img-char-picker" class="sib-img-char-picker"></div>
                    </div>
                    <div class="sib-field">
                        <label>Локации (Окружение) в сцене</label>
                        <div id="sib-img-env-picker" class="sib-img-char-picker"></div>
                    </div>

                    <!-- Инструкция -->
                    <div class="sib-field sib-field-prompt" id="sib-img-instruction-wrap">
                        <label for="sib-img-ed-instruction">Инструкция для AI (request-режим)</label>
                        <div class="sib-prompt-hint">Поддерживает <code>{{characters}}</code> и <code>{{environments}}</code>.</div>
                        <textarea id="sib-img-ed-instruction" rows="8"></textarea>
                    </div>
                    <div class="sib-field sib-field-prompt" id="sib-img-template-wrap">
                        <label for="sib-img-ed-template">HTML-шаблон вывода (request-режим)</label>
                        <textarea id="sib-img-ed-template" rows="6"></textarea>
                    </div>
                    <div class="sib-field sib-field-prompt" id="sib-img-injection-wrap" style="display:none;">
                        <label for="sib-img-ed-injection">Текст инъекции (inject-режим)</label>
                        <textarea id="sib-img-ed-injection" rows="8"></textarea>
                    </div>
                </div>
                <div class="sib-editor-footer">
                    <button id="sib-image-btn-back" class="sib-btn sib-btn-ghost">${icon('arrow-left')} Отмена</button>
                    <div class="sib-editor-footer-right">
                        <button id="sib-image-btn-delete" class="sib-btn sib-btn-danger">Удалить</button>
                        <button id="sib-image-btn-save" class="sib-btn sib-btn-primary">Сохранить</button>
                    </div>
                </div>
            </div>
        </section>

        <!-- ВКЛ. ПЕРСОНАЖИ -->
        <section id="sib-tab-char" class="sib-tab-panel" role="tabpanel" aria-labelledby="sib-nav-char" hidden>
            <div id="sib-view-char-list" class="sib-view">
                <div id="sib-char-list" class="sib-block-list-scroll"></div>
                <div class="sib-list-footer">
                    <button id="sib-char-btn-add" class="sib-btn sib-btn-primary">${icon('plus')} Добавить персонажа</button>
                </div>
            </div>

            <!-- Редактор персонажа -->
            <div id="sib-view-char-editor" class="sib-view" style="display:none;">
                <div id="sib-char-editor-form" class="sib-editor-form">
                    <div class="sib-field"><label for="sib-char-ed-name">Имя персонажа</label><input type="text" id="sib-char-ed-name" /></div>
                    <div class="sib-field">
                        <label for="sib-char-ed-folder">Папка (категория)</label>
                        <input type="text" id="sib-char-ed-folder" placeholder="Например: Выжившие" list="sib-char-folder-list" />
                        <datalist id="sib-char-folder-list"></datalist>
                    </div>
                    <div class="sib-field"><label for="sib-char-ed-appearance">Внешность</label><textarea id="sib-char-ed-appearance" rows="3"></textarea></div>
                    
                    <!-- Динамические аутфиты -->
                    <div class="sib-field" style="margin-top:10px;">
                        <label>Аутфиты (Гардероб)</label>
                        <div id="sib-char-outfits-container"></div>
                        <button id="sib-char-btn-add-outfit" class="sib-btn sib-btn-ghost">${icon('plus')} Добавить аутфит</button>
                    </div>
                </div>
                <div class="sib-editor-footer">
                    <button id="sib-char-btn-back" class="sib-btn sib-btn-ghost">${icon('arrow-left')} Отмена</button>
                    <div class="sib-editor-footer-right">
                        <button id="sib-char-btn-delete" class="sib-btn sib-btn-danger">Удалить</button>
                        <button id="sib-char-btn-save" class="sib-btn sib-btn-primary">Сохранить</button>
                    </div>
                </div>
            </div>
        </section>

        <!-- ВКЛ. ОКРУЖЕНИЕ -->
        <section id="sib-tab-env" class="sib-tab-panel" role="tabpanel" aria-labelledby="sib-nav-env" hidden>
            <div id="sib-view-env-list" class="sib-view">
                <div id="sib-env-list" class="sib-block-list-scroll"></div>
                <div class="sib-list-footer">
                    <button id="sib-env-btn-add" class="sib-btn sib-btn-primary">${icon('plus')} Добавить локацию</button>
                </div>
            </div>

            <!-- Редактор окружения -->
            <div id="sib-view-env-editor" class="sib-view" style="display:none;">
                <div id="sib-env-editor-form" class="sib-editor-form">
                    <div class="sib-field"><label for="sib-env-ed-name">Название локации</label><input type="text" id="sib-env-ed-name" /></div>
                    <div class="sib-field">
                        <label for="sib-env-ed-folder">Папка (категория)</label>
                        <input type="text" id="sib-env-ed-folder" placeholder="Например: База" list="sib-env-folder-list" />
                        <datalist id="sib-env-folder-list"></datalist>
                    </div>
                    <div class="sib-field"><label for="sib-env-ed-desc">Описание</label><textarea id="sib-env-ed-desc" rows="4"></textarea></div>
                </div>
                <div class="sib-editor-footer">
                    <button id="sib-env-btn-back" class="sib-btn sib-btn-ghost">${icon('arrow-left')} Отмена</button>
                    <div class="sib-editor-footer-right">
                        <button id="sib-env-btn-delete" class="sib-btn sib-btn-danger">Удалить</button>
                        <button id="sib-env-btn-save" class="sib-btn sib-btn-primary">Сохранить</button>
                    </div>
                </div>
            </div>

        </section>

        <!-- ВКЛ. ОБЩИЕ НАСТРОЙКИ -->
        <section id="sib-tab-global" class="sib-tab-panel" role="tabpanel" aria-labelledby="sib-nav-global" hidden>
            <div class="sib-view sib-global-form">
                <div class="sib-editor-form">
                    <div class="sib-field">
                        <label for="sib-g-theme">Тема оформления</label>
                        <select id="sib-g-theme">
                            <option value="light">Светлая (Пергамент)</option>
                            <option value="dark">Тёмная (Кибер-HUD)</option>
                            <option value="sillytavern">Как в SillyTavern</option>
                        </select>
                    </div>
                    <div class="sib-field">
                        <label for="sib-g-quick-theme">Стиль окна быстрой настройки сцены</label>
                        <select id="sib-g-quick-theme">
                            <option value="extension">Как в расширении</option>
                            <option value="sillytavern">Тема SillyTavern</option>
                        </select>
                    </div>
                    <div class="sib-field sib-field-check"><label><input type="checkbox" id="sib-g-quick-enabled" /> Включить панель быстрой настройки сцены</label></div>
                    <div class="sib-field-row">
                        <div class="sib-field">
                            <label for="sib-g-quick-icon">Значок кнопки</label>
                            <select id="sib-g-quick-icon">${Object.entries(quickLauncherIcons).map(([name, label]) => `<option value="${name}">${label}</option>`).join('')}</select>
                        </div>
                        <div class="sib-field">
                            <label for="sib-g-quick-size">Размер кнопки: <output id="sib-g-quick-size-value"></output></label>
                            <input type="range" id="sib-g-quick-size" min="32" max="84" />
                        </div>
                        <div class="sib-field">
                            <label for="sib-g-quick-opacity">Непрозрачность: <output id="sib-g-quick-opacity-value"></output></label>
                            <input type="range" id="sib-g-quick-opacity" min="20" max="100" />
                        </div>
                    </div>
                    <div class="sib-field">
                        <label for="sib-g-quick-color">Цвет кнопки</label>
                        <div class="sib-quick-color-controls">
                            <input type="color" id="sib-g-quick-color" />
                            <button id="sib-g-quick-color-reset" class="sib-btn sib-btn-ghost">Цвет темы</button>
                        </div>
                    </div>
                    <div class="sib-field sib-field-check"><label><input type="checkbox" id="sib-g-collapse" /> Сворачивать блоки по умолчанию</label></div>
                    <div class="sib-field sib-field-check"><label><input type="checkbox" id="sib-g-showname" /> Показывать заголовок блока</label></div>
                    <div class="sib-field sib-field-check"><label><input type="checkbox" id="sib-g-animate" /> Анимация появления</label></div>
                    
                    <div class="sib-backup">
                        <strong>Резервное копирование</strong>
                        <div class="sib-backup-actions">
                            <button id="sib-btn-export" class="sib-btn sib-btn-primary">${icon('file-export')} Экспорт (Backup)</button>
                            <button id="sib-btn-import" class="sib-btn sib-btn-danger">${icon('file-import')} Импорт</button>
                            <input type="file" id="sib-import-file" accept=".json" style="display:none;" />
                        </div>
                        <div class="sib-prompt-hint">Импорт заменит настройки, блоки, персонажей и локации.</div>
                    </div>
                </div>
                <div class="sib-editor-footer">
                    <button id="sib-btn-global-save" class="sib-btn sib-btn-primary">Сохранить</button>
                </div>
            </div>
        </section>
        </div>
        </div>

        <div class="sib-window-resize" data-sib-resize="e" aria-hidden="true"></div>
        <div class="sib-window-resize" data-sib-resize="s" aria-hidden="true"></div>
        <div class="sib-window-resize" data-sib-resize="se" aria-hidden="true"></div>
    </div>
</div>`;
}

function bindModalEvents() {
    $('#sib-modal-close').on('click', closeSettingsModal);
    $('#sib-modal-overlay').on('click', e => { if ($(e.target).is('#sib-modal-overlay')) closeSettingsModal(); });
    $('#sib-tabs').on('click', '.sib-tab', function () { switchTab(this.dataset.tab); });
    $('#sib-tabs').on('keydown', '.sib-tab', function (event) {
        const ids = Object.keys(tabs);
        const index = ids.indexOf(this.dataset.tab);
        const next = { ArrowLeft: (index + ids.length - 1) % ids.length, ArrowRight: (index + 1) % ids.length, Home: 0, End: ids.length - 1 }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        switchTab(ids[next]);
        $(`#sib-nav-${ids[next]}`).trigger('focus');
    });
    $('#sib-modal').on('keydown', event => {
        if (event.key === 'Escape') {
            event.stopPropagation();
            if (!modalWindow.finish() && !cardDrag.cancel()) closeSettingsModal();
        }
        if (event.key !== 'Tab') return;
        const controls = $('#sib-modal').find('button, input, select, textarea, summary').filter(':visible:not(:disabled):not([tabindex="-1"])');
        const boundary = event.shiftKey ? controls.first() : controls.last();
        if (event.target !== boundary[0]) return;
        event.preventDefault();
        (event.shiftKey ? controls.last() : controls.first()).trigger('focus');
    });
    $('#sib-folder-toggle').on('click', () => {
        foldersCollapsed = !foldersCollapsed;
        syncFolderToggle();
    });
    $('#sib-folder-add').on('click', () => {
        const form = $('#sib-folder-create');
        if (!form.prop('hidden')) return closeFolderForm(true);
        form.prop('hidden', false);
        $('#sib-folder-add').attr('aria-expanded', 'true');
        $('#sib-folder-name').trigger('focus');
    });
    $('#sib-folder-cancel').on('click', () => closeFolderForm(true));
    $('#sib-folder-name').on('input', () => $('#sib-folder-error').empty());
    $('#sib-folder-create').on('submit', event => {
        event.preventDefault();
        const tab = activeTab;
        const name = normalizeFolderName($('#sib-folder-name').val());
        if (!name) {
            $('#sib-folder-error').text('Укажите непустое название папки.');
            return;
        }
        if (!addFolder(collections[tab].storage, name)) {
            $('#sib-folder-error').text('Папка с таким названием уже есть.');
            return;
        }
        selectFolder(tab, name);
    });

    // Инфоблоки
    $('#sib-info-btn-add').on('click', () => startEditing('info'));
    $('#sib-info-btn-back').on('click', () => finishEditing('info'));
    $('#sib-info-btn-save').on('click', saveInfoEditor);
    $('#sib-info-btn-delete').on('click', () => {
        const id = $('#sib-modal').data('editing-info-id');
        if (!id || !confirm('Удалить этот блок?')) return;
        removeInfoBlock(id);
        finishEditing('info');
    });

    // Картинки
    $('#sib-image-btn-add').on('click', () => startEditing('image'));
    $('#sib-image-btn-back').on('click', () => finishEditing('image'));
    $('#sib-image-btn-save').on('click', saveImageEditor);
    $('#sib-image-btn-delete').on('click', () => {
        const id = $('#sib-modal').data('editing-image-id');
        if (!id || !confirm('Удалить этот блок?')) return;
        removeImageBlock(id);
        finishEditing('image');
    });
    $('#sib-img-ed-mode').on('change', syncImageModeFields);

    // Персонажи
    $('#sib-char-btn-add').on('click', () => startEditing('char'));
    $('#sib-char-btn-back').on('click', () => finishEditing('char'));
    $('#sib-char-btn-save').on('click', saveCharEditor);
    $('#sib-char-btn-delete').on('click', () => {
        const id = $('#sib-modal').data('editing-char-id');
        if (!id || !confirm('Удалить персонажа?')) return;
        removeCharacter(id);
        finishEditing('char');
    });

    // Добавление аутфита
    $('#sib-char-btn-add-outfit').on('click', () => {
        const newId = generateId('out');
        currentOutfits.push({ id: newId, name: '', value: '' });
        if (!currentActiveOutfitId) currentActiveOutfitId = newId;
        renderOutfits();
    });

    // Окружение
    $('#sib-env-btn-add').on('click', () => startEditing('env'));
    $('#sib-env-btn-back').on('click', () => finishEditing('env'));
    $('#sib-env-btn-save').on('click', saveEnvEditor);
    $('#sib-env-btn-delete').on('click', () => {
        const id = $('#sib-modal').data('editing-env-id');
        if (!id || !confirm('Удалить локацию?')) return;
        removeEnvironment(id);
        finishEditing('env');
    });

    // Global
    $('#sib-btn-global-save').on('click', saveGlobalSettings);
    $('#sib-g-theme').on('change', function () {
        getSettings().display.theme = this.value;
        saveSettings();
        applyTheme();
        loadQuickLauncherForm();
    });
    $('#sib-g-quick-theme').on('change', function () {
        getSettings().display.quickPanelTheme = this.value;
        saveSettings();
        loadQuickLauncherForm();
    });
    $('#sib-g-quick-enabled').on('change', function () {
        getSettings().display.quickPanelEnabled = this.checked;
        saveSettings();
    });
    $('#sib-g-quick-icon').on('change', function () { saveQuickLauncher({ icon: this.value }); });
    $('#sib-g-quick-size').on('input', function () { saveQuickLauncher({ size: this.valueAsNumber }); });
    $('#sib-g-quick-opacity').on('input', function () { saveQuickLauncher({ opacity: this.valueAsNumber }); });
    $('#sib-g-quick-color').on('input', function () { saveQuickLauncher({ color: this.value }); });
    $('#sib-g-quick-color-reset').on('click', () => {
        saveQuickLauncher({ color: '' });
        loadQuickLauncherForm();
    });

    // ── ОБРАБОТЧИКИ ЭКСПОРТА И ИМПОРТА ──
    $('#sib-btn-export').on('click', exportData);
    
    $('#sib-btn-import').on('click', () => {
        if (confirm('Внимание! Это действие полностью перезапишет все твои блоки, персонажей и локации. Продолжить?')) {
            $('#sib-import-file').click();
        }
    });

    $('#sib-import-file').on('change', async function() {
        const file = this.files[0];
        if (!file) return;
        try {
            await importData(file);
            $(this).val(''); // Очищаем input
            
            // Перезагружаем страницу, чтобы изменения вступили в силу
            setTimeout(() => location.reload(), 2000);
        } catch (e) {
            $(this).val('');
        }
    });
}

function switchTab(tab) {
    if (tab !== activeTab) closeFolderForm();
    cardDrag.cancel();
    activeTab = tab;
    $('#sib-tabs .sib-tab').each(function () {
        const selected = this.dataset.tab === tab;
        $(this).attr({ 'aria-selected': String(selected), tabindex: selected ? 0 : -1 });
    });
    $('#sib-main .sib-tab-panel').prop('hidden', true);
    $(`#sib-tab-${tab}`).prop('hidden', false);
    $('#sib-sidebar').prop('hidden', tab === 'global');
    if (tab === 'global') return;
    renderCollection(tab);
    if (tab === 'image' && navigation.image.editing) refreshScenePickers();
}

function folderOf(item) { return normalizeFolderName(item.folder); }

function syncFolderToggle() {
    $('#sib-sidebar-content').prop('hidden', foldersCollapsed);
    $('#sib-sidebar').toggleClass('sib-sidebar-collapsed', foldersCollapsed);
    const label = foldersCollapsed ? 'Развернуть папки' : 'Свернуть папки';
    $('#sib-folder-toggle').attr({ 'aria-expanded': String(!foldersCollapsed), 'aria-label': label, title: label });
}

function closeFolderForm(restoreFocus = false) {
    $('#sib-folder-create').prop('hidden', true);
    $('#sib-folder-add').attr('aria-expanded', 'false');
    $('#sib-folder-name').val('');
    $('#sib-folder-error').empty();
    if (restoreFocus) $('#sib-folder-add').trigger('focus');
}

function selectFolder(tab, folder) {
    navigation[tab].folder = folder;
    navigation[tab].editorVisible = false;
    closeFolderForm();
    if (mobileWindow.matches) foldersCollapsed = true;
    renderCollection(tab);
    $(`#${collections[tab].list}`).scrollTop(0);
    (foldersCollapsed ? $('#sib-folder-toggle') : $('#sib-folders [aria-pressed="true"]')).trigger('focus');
}

function renderCollection(tab) {
    cardDrag.cancel();
    const collection = collections[tab];
    const state = navigation[tab];
    const { items, folderNames, groups } = getFolderLayout(collection.storage);
    if (state.folder !== null && !folderNames.includes(state.folder)) state.folder = null;
    const folders = $('#sib-folders').empty();
    for (const folder of [null, ...folderNames]) {
        const selected = state.folder === folder;
        const button = $('<button type="button" class="sib-folder-button"><span></span><small></small></button>');
        button.prepend(icon(folder === null ? 'layer-group' : selected ? 'folder-open' : 'folder'));
        button.find('span').text(folder === null ? 'Все' : folder);
        button.find('small').text(folder === null ? items.length : (groups.get(folder)?.length ?? 0));
        button.attr('aria-pressed', String(selected)).on('click', () => selectFolder(tab, folder));
        if (folder !== null) button.attr('data-sib-drop-folder', folder);
        folders.append(button);
    }
    syncFolderToggle();

    const list = $(`#${collection.list}`).empty();
    const toolbar = $(`#sib-view-${tab}-list .sib-list-footer`);
    toolbar.find('.sib-resume-editor').remove();
    if (state.editing && !state.editorVisible) {
        $('<button type="button" class="sib-btn sib-btn-ghost sib-resume-editor"></button>')
            .append(icon('pen'), ' Вернуться к редактору')
            .on('click', () => startEditing(tab, $('#sib-modal').data(`editing-${tab}-id`)))
            .prependTo(toolbar);
    }
    const suggestions = $(`#sib-${tab}-folder-list`).empty();
    for (const folder of folderNames) suggestions.append($('<option>').val(folder));

    if (state.folder === null) {
        if (!items.length) list.append($('<div class="sib-empty">').text(collection.empty));
        for (const folder of folderNames) {
            if (groups.get(folder).length) list.append(buildFolderGroup(tab, folder, groups.get(folder)));
        }
    } else {
        list.append(buildFolderGroup(tab, state.folder, groups.get(state.folder) ?? []));
    }
    list.append(buildFolderGroup(tab, '', groups.get('') ?? []));
    showView(tab);
}

function buildFolderGroup(tab, folder, items) {
    const section = $('<section class="sib-folder-group"><h3 class="sib-folder-heading"></h3></section>');
    section.toggleClass('sib-unfiled', !folder);
    section.find('h3').append(icon(folder ? 'folder-open' : 'inbox'), $('<span>').text(folder || 'Без папки'));
    for (const item of items) section.append(buildCard(tab, item));
    if (!items.length) section.append($('<div class="sib-folder-placeholder">').text('Перетащите карточку сюда'));
    section.attr('data-sib-drop-folder', folder);
    return section;
}

function showDragFolders({ folder }) {
    const panel = $('#sib-drag-folders');
    const targets = foldersCollapsed ? $('#sib-folders [data-sib-drop-folder]').toArray() : [];
    for (const target of targets) {
        const name = target.dataset.sibDropFolder;
        if (name === folder) continue;
        panel.append($('<div class="sib-drag-folder">').attr('data-sib-drop-folder', name)
            .append(icon('folder'), $('<span>').text(target.querySelector('span').textContent)));
    }
    if (folder) {
        panel.prepend($('<div class="sib-drag-folder">').attr('data-sib-drop-folder', '')
            .append(icon('inbox'), $('<span>').text('Убрать из папки')));
    }
    if (panel.children().length) panel.prop('hidden', false).scrollTop(0);
}

function dropCard({ tab, id, folder: previousFolder }, target) {
    if (tab !== activeTab || !moveCollectionItem(collections[tab].storage, id, target)) return;
    const { folder } = target;
    // Скрытый редактор не должен вернуть прежнюю категорию при сохранении.
    if (folder !== previousFolder && navigation[tab].editing && $('#sib-modal').data(`editing-${tab}-id`) === id) {
        const field = $(`#sib-${tab === 'image' ? 'img' : tab}-ed-folder`);
        if (normalizeFolderName(field.val()) === previousFolder) field.val(folder);
    }
    renderCollection(tab);
}

function buildCard(tab, item) {
    const { icon: collectionIcon, toggle } = collections[tab];
    const card = $('<div class="sib-block-item">').toggleClass('sib-item-enabled', !!item.enabled);
    const edit = $(`<button type="button" class="sib-card-edit">${icon(collectionIcon)}
        <span class="sib-card-copy"><span class="sib-item-name"></span><span class="sib-item-profile"></span></span>${icon('pen')}</button>`);
    const details = {
        info: item.profile,
        image: `${item.mode || 'request'} · ${item.profile || '—'}`,
        char: item.appearance,
        env: item.description,
    }[tab];
    edit.find('.sib-item-name').text(item.name);
    edit.find('.sib-item-profile').toggleClass('sib-item-description', tab === 'char' || tab === 'env').text(details || '—');
    edit.data('itemId', item.id).on('click', () => startEditing(tab, item.id));
    card.append(edit);
    if (toggle) {
        const control = $('<label class="sib-toggle-wrap"><input type="checkbox"><span class="sib-toggle-slider"></span></label>');
        control.find('input').prop('checked', !!item.enabled).attr('aria-label', `Включить: ${item.name}`).on('change', function () {
            toggle(item.id);
            card.toggleClass('sib-item-enabled', this.checked);
        });
        card.append(control);
    }
    card.prepend(`<span class="sib-drag-handle" title="Перетащить карточку">${icon('grip-vertical')}</span>`);
    cardDrag.registerCard(card[0], { tab, id: item.id, folder: folderOf(item), name: item.name });
    return card;
}

function showView(tab) {
    const editing = navigation[tab].editorVisible;
    $(`#sib-view-${tab}-list`).toggle(!editing);
    $(`#sib-view-${tab}-editor`).toggle(editing);
}

function startEditing(tab, id = null) {
    const state = navigation[tab];
    const sameItem = state.editing && $('#sib-modal').data(`editing-${tab}-id`) === id;
    if (state.editing && !sameItem && !confirm('Заменить открытый редактор? Несохранённые изменения будут потеряны.')) return;
    if (!sameItem) {
        collections[tab].open(id);
        $(`#sib-view-${tab}-editor .sib-editor-form`).scrollTop(0);
    }
    state.editing = true;
    state.editorVisible = true;
    showView(tab);
    $(`#sib-view-${tab}-editor input[type="text"]`).first().trigger('focus');
}

function finishEditing(tab, savedFolder, savedId) {
    const state = navigation[tab];
    if (savedFolder && state.folder !== null) state.folder = savedFolder;
    state.editing = false;
    state.editorVisible = false;
    renderCollection(tab);
    const cards = $(`#${collections[tab].list} .sib-card-edit`);
    const savedCard = cards.filter(function () { return savedId !== undefined && $(this).data('itemId') === savedId; });
    (savedCard.length ? savedCard : cards.length ? cards.first() : $(`#sib-${tab}-btn-add`)).trigger('focus');
}

// ── INFO BLOCKS ──────────────────────────────────────────────
function openInfoEditor(blockId) {
    const b = blockId ? getInfoBlockById(blockId) : null;
    $('#sib-modal').data('editing-info-id', blockId || null);
    $('#sib-info-ed-name').val(b?.name || ''); $('#sib-info-ed-folder').val(b ? folderOf(b) : navigation.info.folder ?? '');
    $('#sib-info-ed-group').val(b?.groupId || ''); $('#sib-info-ed-temperature').val(b?.temperature ?? 0.7);
    $('#sib-info-ed-maxtokens').val(b?.maxTokens ?? 800); $('#sib-info-ed-context').val(b?.contextMessages ?? 6);
    $('#sib-info-ed-swipe').prop('checked', b?.triggerOnSwipe ?? true); $('#sib-info-ed-prompt').val(b?.prompt || '');
    fillProfileSelect('#sib-info-ed-profile', b?.profile || '');
    $('#sib-info-btn-delete').toggle(!!blockId);
}
function saveInfoEditor() {
    const data = {
        name: $('#sib-info-ed-name').val().trim(), folder: normalizeFolderName($('#sib-info-ed-folder').val()),
        profile: $('#sib-info-ed-profile').val(), groupId: $('#sib-info-ed-group').val().trim(),
        temperature: readTemperature('#sib-info-ed-temperature'),
        maxTokens: parseInt($('#sib-info-ed-maxtokens').val(), 10) || 800,
        contextMessages: parseInt($('#sib-info-ed-context').val(), 10) || 6,
        triggerOnSwipe: $('#sib-info-ed-swipe').is(':checked'), prompt: $('#sib-info-ed-prompt').val().trim()
    };
    if (!data.name || !data.profile || !data.prompt) return alert('Заполните обязательные поля');
    const existingId = $('#sib-modal').data('editing-info-id');
    const id = existingId || generateId('sib-info');
    if (existingId) updateInfoBlock(id, data); else addInfoBlock({ id, enabled: true, ...data });
    finishEditing('info', data.folder, id);
}

// ── IMAGE BLOCKS ─────────────────────────────────────────────
function openImageEditor(blockId) {
    const b = blockId ? getImageBlockById(blockId) : null;
    $('#sib-modal').data('editing-image-id', blockId || null);
    $('#sib-img-ed-name').val(b?.name || ''); $('#sib-img-ed-mode').val(b?.mode || 'request');
    $('#sib-img-ed-folder').val(b ? folderOf(b) : navigation.image.folder ?? '');
    $('#sib-img-ed-temperature').val(b?.temperature ?? 0.7); $('#sib-img-ed-maxtokens').val(b?.maxTokens ?? 400);
    $('#sib-img-ed-context').val(b?.contextMessages ?? 6); $('#sib-img-ed-swipe').prop('checked', b?.triggerOnSwipe ?? true);
    $('#sib-img-ed-instruction').val(b?.promptInstruction || ''); $('#sib-img-ed-template').val(b?.htmlTemplate || '');
    $('#sib-img-ed-injection').val(b?.injectionTemplate || '');
    fillProfileSelect('#sib-img-ed-profile', b?.profile || '');
    renderScenePicker(scenePickers[0], b?.characterIds || []);
    renderScenePicker(scenePickers[1], b?.environmentIds || []);
    syncImageModeFields();
    $('#sib-image-btn-delete').toggle(!!blockId);
}
function syncImageModeFields() {
    const mode = $('#sib-img-ed-mode').val();
    if (mode === 'inject') { $('#sib-img-instruction-wrap, #sib-img-template-wrap').hide(); $('#sib-img-injection-wrap').show(); }
    else { $('#sib-img-instruction-wrap, #sib-img-template-wrap').show(); $('#sib-img-injection-wrap').hide(); }
}
function saveImageEditor() {
    refreshScenePickers();
    const [characterIds, environmentIds] = scenePickers.map(getSelectedSceneIds);
    
    const data = {
        name: $('#sib-img-ed-name').val().trim(), profile: $('#sib-img-ed-profile').val(), mode: $('#sib-img-ed-mode').val(),
        folder: normalizeFolderName($('#sib-img-ed-folder').val()),
        temperature: readTemperature('#sib-img-ed-temperature'), maxTokens: parseInt($('#sib-img-ed-maxtokens').val(), 10) || 400,
        contextMessages: parseInt($('#sib-img-ed-context').val(), 10) || 6, triggerOnSwipe: $('#sib-img-ed-swipe').is(':checked'),
        promptInstruction: $('#sib-img-ed-instruction').val().trim(), htmlTemplate: $('#sib-img-ed-template').val().trim(),
        injectionTemplate: $('#sib-img-ed-injection').val().trim(), characterIds, environmentIds
    };
    if (!data.name || !data.profile) return alert('Заполните обязательные поля');
    const existingId = $('#sib-modal').data('editing-image-id');
    const id = existingId || generateId('sib-img');
    if (existingId) updateImageBlock(id, data); else addImageBlock({ id, enabled: true, ...data });
    finishEditing('image', data.folder, id);
}

// ── CHARACTERS & OUTFITS ─────────────────────────────────────
function renderOutfits() {
    const container = $('#sib-char-outfits-container').empty();
    if (!currentOutfits.length) return container.append('<div class="sib-muted">Гардероб пуст.</div>');
    currentOutfits.forEach(o => {
        const row = $(`
            <div class="sib-outfit-row">
                <input type="radio" name="sib-active-outfit" aria-label="Активный аутфит" title="Выбрать активным">
                <div class="sib-outfit-fields">
                    <input type="text" class="sib-outfit-name" aria-label="Название аутфита" placeholder="Название (напр. Тактика)">
                    <textarea class="sib-outfit-val" rows="2" aria-label="Описание аутфита" placeholder="Одежда..."></textarea>
                </div>
                <button type="button" class="sib-btn-icon sib-btn-del-outfit" aria-label="Удалить аутфит" title="Удалить аутфит">${icon('trash')}</button>
            </div>
        `);
        row.find('input[type="radio"]').prop('checked', o.id === currentActiveOutfitId).on('change', () => { currentActiveOutfitId = o.id; });
        row.find('.sib-outfit-name').val(o.name).on('input', function() { o.name = $(this).val(); });
        row.find('.sib-outfit-val').val(o.value).on('input', function() { o.value = $(this).val(); });
        row.find('.sib-btn-del-outfit').on('click', function() {
            currentOutfits = currentOutfits.filter(x => x.id !== o.id);
            if (currentActiveOutfitId === o.id) currentActiveOutfitId = currentOutfits[0]?.id || null;
            renderOutfits();
        });
        container.append(row);
    });
}
function openCharEditor(charId) {
    const c = charId ? getCharacterById(charId) : null;
    $('#sib-modal').data('editing-char-id', charId || null);
    $('#sib-char-ed-name').val(c?.name || ''); 
    $('#sib-char-ed-folder').val(c ? folderOf(c) : navigation.char.folder ?? '');
    $('#sib-char-ed-appearance').val(c?.appearance || '');
    
    currentOutfits = c?.outfits ? JSON.parse(JSON.stringify(c.outfits)) : [];
    if (!currentOutfits.length && c?.outfit) currentOutfits.push({ id: generateId('out'), name: 'Базовый', value: c.outfit });
    currentActiveOutfitId = c?.activeOutfitId || (currentOutfits.length ? currentOutfits[0].id : null);
    
    renderOutfits();
    $('#sib-char-btn-delete').toggle(!!charId);
}

function saveCharEditor() {
    const name = $('#sib-char-ed-name').val().trim();
    const folder = normalizeFolderName($('#sib-char-ed-folder').val());
    const appearance = $('#sib-char-ed-appearance').val().trim();
    if (!name) return alert('Введите имя персонажа');
    
    const existingId = $('#sib-modal').data('editing-char-id');
    const id = existingId || generateId('sib-char');
    const data = { name, folder, appearance, outfits: currentOutfits, activeOutfitId: currentActiveOutfitId };
    if (existingId) updateCharacter(id, data); else addCharacter({ id, ...data });
    finishEditing('char', folder, id);
}

// ── ENVIRONMENTS ─────────────────────────────────────────────
function openEnvEditor(envId) {
    const e = envId ? getEnvironmentById(envId) : null;
    $('#sib-modal').data('editing-env-id', envId || null);
    $('#sib-env-ed-name').val(e?.name || ''); 
    $('#sib-env-ed-folder').val(e ? folderOf(e) : navigation.env.folder ?? '');
    $('#sib-env-ed-desc').val(e?.description || '');
    $('#sib-env-btn-delete').toggle(!!envId);
}

function saveEnvEditor() {
    const name = $('#sib-env-ed-name').val().trim();
    const folder = normalizeFolderName($('#sib-env-ed-folder').val());
    const description = $('#sib-env-ed-desc').val().trim();
    if (!name) return alert('Введите название локации');
    
    const existingId = $('#sib-modal').data('editing-env-id');
    const id = existingId || generateId('sib-env');
    if (existingId) updateEnvironment(id, { name, folder, description }); else addEnvironment({ id, name, folder, description });
    finishEditing('env', folder, id);
}

// ── PICKERS ──────────────────────────────────────────────────
const scenePickers = [
    { selector: '#sib-img-char-picker', storage: 'characters', empty: 'Нет персонажей' },
    { selector: '#sib-img-env-picker', storage: 'environments', empty: 'Нет локаций' },
];

function getSelectedSceneIds({ selector }) {
    return $(selector).find('input:checked').map(function () { return $(this).data('id'); }).get();
}

function refreshScenePickers() {
    for (const picker of scenePickers) {
        renderScenePicker(picker, getSelectedSceneIds(picker), true);
    }
}

function renderScenePicker({ selector, storage, empty }, selectedIds, preserveGroups = false) {
    const picker = $(selector);
    const { items, groups } = getFolderLayout(storage);
    const signature = JSON.stringify(items.map(item => [item.id, item.name, folderOf(item)]));
    if (preserveGroups && picker.data('signature') === signature) return;
    const openFolders = new Set(preserveGroups ? picker.find('details[open]').map(function () { return this.dataset.folder; }).get() : []);
    picker.empty().data('signature', signature);
    if (!items.length) return picker.append($('<div class="sib-muted">').text(empty));
    for (const [folder, entries] of groups) {
        if (!entries.length) continue;
        const group = $('<details class="sib-picker-group"><summary class="sib-picker-header"></summary><div class="sib-picker-content"></div></details>');
        group.attr('data-folder', folder).prop('open', openFolders.has(folder) || entries.some(item => selectedIds.includes(item.id)));
        group.find('summary').text(folder || 'Без папки');
        const content = group.find('.sib-picker-content');
        for (const item of entries) {
            const row = $('<label class="sib-img-char-pick-row"><input type="checkbox"><span></span></label>');
            row.find('input').data('id', item.id).prop('checked', selectedIds.includes(item.id));
            row.find('span').text(item.name);
            content.append(row);
        }
        picker.append(group);
    }
}

// ── GLOBAL & HELPERS ─────────────────────────────────────────
function applyTheme() {
    const theme = getDisplayTheme();
    $('#sib-modal-overlay').attr('data-sib-theme', theme);
    $('#sib-g-theme').val(theme);
}

function loadGlobalForm() {
    const display = getSettings().display;
    $('#sib-g-quick-theme').val(display.quickPanelTheme === 'sillytavern' ? 'sillytavern' : 'extension');
    loadQuickLauncherForm();
    $('#sib-g-collapse').prop('checked', display.collapseByDefault);
    $('#sib-g-showname').prop('checked', display.showBlockName);
    $('#sib-g-animate').prop('checked', display.animateIn);
}

function loadQuickLauncherForm() {
    const { enabled, icon, size, opacity, color } = getQuickLauncherSettings();
    $('#sib-g-quick-enabled').prop('checked', enabled);
    $('#sib-g-quick-icon').val(icon);
    $('#sib-g-quick-size').val(size);
    $('#sib-g-quick-opacity').val(opacity);
    updateQuickLauncherLabels({ size, opacity, color });
    $('#sib-g-quick-color').val(color || (getSettings().display.theme === 'light' ? '#2a7b76' : '#22c55e'));
}

function updateQuickLauncherLabels({ size, opacity, color }) {
    $('#sib-g-quick-size-value').text(`${size} px`);
    $('#sib-g-quick-opacity-value').text(`${opacity}%`);
    $('#sib-g-quick-opacity').attr('aria-valuetext', `${opacity}% непрозрачности`);
    $('#sib-g-quick-color-reset').prop('disabled', !color);
}

function saveQuickLauncher(patch) {
    const display = getSettings().display;
    display.quickLauncher = { ...display.quickLauncher, ...patch };
    saveSettings();
    updateQuickLauncherLabels(getQuickLauncherSettings());
}

function saveGlobalSettings() {
    Object.assign(getSettings().display, {
        collapseByDefault: $('#sib-g-collapse').is(':checked'),
        showBlockName: $('#sib-g-showname').is(':checked'),
        animateIn: $('#sib-g-animate').is(':checked'),
    });
    saveSettings();
    toastr.success('Сохранено');
}

function readTemperature(selector) {
    const value = parseFloat($(selector).val());
    return Number.isFinite(value) ? value : 0.7;
}

function fillProfileSelect(selector, selectedValue) {
    const select = $(selector).empty().append($('<option>').val('').text('— выберите профиль —'));
    const profiles = SillyTavern.getContext().extensionSettings?.connectionManager?.profiles || [];
    for (const profile of profiles) select.append($('<option>').val(profile.name).text(profile.name));
    if (selectedValue && !profiles.some(profile => profile.name === selectedValue)) {
        select.append($('<option>').val(selectedValue).text(`${selectedValue} (недоступен)`));
    }
    select.val(selectedValue);
}
