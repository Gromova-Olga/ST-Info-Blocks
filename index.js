// index.js — ST-Info-Blocks (unified)

import { extension_settings } from '../../../extensions.js';
import { eventSource, event_types } from '../../../../script.js';

import { extensionName, defaultSettings } from './constants/DefaultSettings.js';
import { getSettings, saveSettings, importData, exportData } from './core/StateManager.js';
import { 
    onInfoMessageReceived, 
    onInfoMessageSwiped, 
    runAllInfoBlocks,
    regenInfoBlocksForMessage,
    injectInfoRegenButton 
} from './core/InfoBlockRunner.js';

import {
    onImageMessageReceived,
    onImageMessageSwiped,
    updateInjectionPrompt,
    regenImageBlocksForMessage,
    injectRegenButton,
    runAllImageBlocks
} from './core/ImageBlockRunner.js';

// Удален старый импорт BlockRunner.js

import { initSettingsModal, openSettingsModal } from './ui/SettingsModal.js';
import { initQuickPanel } from './ui/QuickPanel.js';

const extensionFolderPath = `scripts/extensions/third-party/${extensionName}`;

$(document).ready(async function () {
    try {
        console.log(`[${extensionName}] Инициализация...`);

        if (!extension_settings[extensionName]) {
            extension_settings[extensionName] = structuredClone(defaultSettings);
            saveSettings();
        }
        getSettings();
        initSettingsModal();

        // Панель расширений
        const settingsHtml = await $.get(`${extensionFolderPath}/settings.html`);
        $('#extensions_settings2').append(settingsHtml);

        // ── Кнопки Экспорта/Импорта ──────────────────────────────────
        $('#extensions_settings2').append(`
            <div class="sib-export-import-container" style="display:flex; gap:10px; margin-top:15px; padding-top:15px; border-top:1px solid var(--SmartThemeBorderColor);">
                <button id="sib-export-btn" class="menu_button interactable" style="flex: 1;">
                    <i class="fas fa-file-export"></i> Экспорт (Backup)
                </button>
                <button id="sib-import-btn" class="menu_button interactable" style="flex: 1;">
                    <i class="fas fa-file-import"></i> Импорт
                </button>
                <input type="file" id="sib-import-input" accept=".json" style="display:none;" />
            </div>
        `);

        // Обработчик экспорта
        $('#sib-export-btn').on('click', () => {
            exportData();
        });

        // Обработчик импорта (вызывает скрытое окно выбора файла)
        $('#sib-import-btn').on('click', () => {
            if (confirm('Внимание! Импорт полностью перезапишет твои текущие инфоблоки, картинки и персонажей. Продолжить?')) {
                $('#sib-import-input').click();
            }
        });

        // Когда файл выбран
        $('#sib-import-input').on('change', async function() {
            const file = this.files[0];
            if (!file) return;
            
            try {
                await importData(file);
                $(this).val(''); // Очищаем input
                
                // Перезагружаем страницу, чтобы Таверна подхватила новые настройки везде
                setTimeout(() => location.reload(), 2000);
            } catch (e) {
                $(this).val('');
            }
        });

        // Кнопка в топ-баре
        $('#top-settings-holder').append(`
            <div id="sib-top-button" class="drawer fas fa-layer-group" title="ST Info Blocks"
                 style="display:flex;align-items:center;justify-content:center;font-size:20px;opacity:0.7;cursor:pointer;"></div>
        `);

        // Кнопка в wand-меню
        $('#extensionsMenu').append(`
            <div id="sib-wand-container" class="extension_container interactable" tabindex="0">
                <div id="sib-wand-button" class="list-group-item flex-container flexGap5 interactable" tabindex="0" role="listitem">
                    <i class="fas fa-layer-group"></i>
                    <span>ST Info Blocks</span>
                </div>
            </div>
        `);

        // Открытие модалки
        $(document).on('click', '#sib-open-modal-btn, #sib-top-button, #sib-wand-button', openSettingsModal);

        initQuickPanel();

        // ── Кнопка перегенерации промта ──────────────────────────────
        $(document).on('click', '.sib-img-regen-btn', async function () {
            const btn = $(this);
            const mesId = parseInt(btn.attr('data-mesid'), 10);
            if (isNaN(mesId)) {
                console.error(`[${extensionName}] regen btn: не удалось прочитать mesid`, btn[0]);
                return;
            }

            btn.prop('disabled', true).html('<i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i> Промт');
            try {
                await regenImageBlocksForMessage(mesId);
            } catch (err) {
                console.error(`[${extensionName}] Ошибка регена:`, err);
                btn.prop('disabled', false).html('<i class="fa-solid fa-rotate-right" aria-hidden="true"></i> Промт');
            }
        });
        
// ── Кнопки перегенерации (под сообщением) ────────────────────
        $(document).on('click', '.sib-img-regen-btn', async function () {
            const btn = $(this);
            const mesId = parseInt(btn.attr('data-mesid'), 10);
            if (isNaN(mesId)) return;

            btn.prop('disabled', true).html('<i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i> Промт');
            try { await regenImageBlocksForMessage(mesId); } 
            catch (err) { btn.prop('disabled', false).html('<i class="fa-solid fa-rotate-right" aria-hidden="true"></i> Промт'); }
        });

        $(document).on('click', '.sib-info-regen-btn', async function () {
            const btn = $(this);
            const mesId = parseInt(btn.attr('data-mesid'), 10);
            if (isNaN(mesId)) return;

            btn.prop('disabled', true).html('<i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i> Инфо');
            try { await regenInfoBlocksForMessage(mesId); } 
            catch (err) { btn.prop('disabled', false).html('<i class="fa-solid fa-rotate-right" aria-hidden="true"></i> Инфо'); }
        });
        
        // ── Ручная генерация пропущенных (верхняя панель) ────────────
        $(document).on('click', '.sib-manual-gen-info-btn', async function (e) {
            e.preventDefault(); e.stopPropagation();
            const btn = $(this);
            const mesId = btn.closest('.mes').attr('mesid');
            if (!mesId) return;

            const icon = btn.find('i');
            icon.removeClass('fa-bolt').addClass('fa-spinner fa-spin');
            
            try { await runAllInfoBlocks(mesId, { isSwipe: false, force: true }); } 
            finally { icon.removeClass('fa-spinner fa-spin').addClass('fa-bolt'); }
        });

        $(document).on('click', '.sib-manual-gen-img-btn', async function (e) {
            e.preventDefault(); e.stopPropagation();
            const btn = $(this);
            const mesId = btn.closest('.mes').attr('mesid');
            if (!mesId) return;

            const icon = btn.find('i');
            icon.removeClass('fa-image').addClass('fa-spinner fa-spin');
            
            try { await runAllImageBlocks(mesId, { isSwipe: false, force: true }); } 
            finally { icon.removeClass('fa-spinner fa-spin').addClass('fa-image'); }
        });

        // ── Функция создания кнопок ручной генерации ─────────────────
        function injectManualGenButtons(mesId) {
            const mesEl = $(`.mes[mesid="${mesId}"]`);
            if (!mesEl.length) return; 
    
            const btnContainer = mesEl.find('.mes_buttons');
            if (!btnContainer.length) return;
        
            if (!btnContainer.find('.sib-manual-gen-info-btn').length) {
                btnContainer.append(`
                    <div class="mes_button sib-manual-gen-info-btn interactable" 
                        title="Принудительно сгенерировать инфоблоки" data-mesid="${mesId}">
                        <i class="fas fa-bolt"></i>
                    </div>
                `);
            }

            if (!btnContainer.find('.sib-manual-gen-img-btn').length) {
                btnContainer.append(`
                    <div class="mes_button sib-manual-gen-img-btn interactable" 
                        title="Принудительно сгенерировать картинки" data-mesid="${mesId}">
                        <i class="fas fa-image"></i>
                    </div>
                `);
            }
        }

        // ── События генерации (injection-режим image-блоков) ─────────
        eventSource.on(event_types.GENERATION_STARTED, () => {
            updateInjectionPrompt();
        });

        // ── Входящие сообщения ───────────────────────────────────────
        eventSource.on(event_types.MESSAGE_RECEIVED, (mesId) => {
            const mesEl = $(`.mes[mesid="${mesId}"]`);
            if (mesEl.attr('is_user') === 'true') return;
            onInfoMessageReceived(mesId);
            onImageMessageReceived(mesId);
        });

        // ── Свайп ────────────────────────────────────────────────────
        eventSource.on(event_types.MESSAGE_SWIPED, (mesId) => {
            onInfoMessageSwiped(mesId);
            onImageMessageSwiped(mesId);
        });

        // ── Кнопки регена при загрузке / смене чата ──────────────────
        function injectRegenButtonsForAllPosts() {
            $('.mes').each(function () {
                const mesId = $(this).attr('mesid');
                if (mesId !== undefined) {
                    // Кнопку регена (кружок) оставляем только для бота
                    if ($(this).attr('is_user') !== 'true') {
                        injectRegenButton(mesId);
                        injectInfoRegenButton(mesId);
                    }
                    // Молоточек вешаем на все сообщения
                    injectManualGenButtons(mesId);
                }
            });
        }

        let observerDebounceTimer = null;
        const chatObserver = new MutationObserver(() => {
            clearTimeout(observerDebounceTimer);
            observerDebounceTimer = setTimeout(injectRegenButtonsForAllPosts, 300);
        });

        function attachChatObserver() {
            const chatContainer = document.getElementById('chat');
            if (chatContainer) {
                chatObserver.disconnect();
                chatObserver.observe(chatContainer, { childList: true, subtree: false });
            }
        }

        attachChatObserver();
        eventSource.on(event_types.CHAT_CHANGED, () => {
            setTimeout(attachChatObserver, 100);
            setTimeout(injectRegenButtonsForAllPosts, 1000);
        });

        // ── Кнопка регена при каждом рендере поста ───────────────────
        eventSource.on(event_types.CHARACTER_MESSAGE_RENDERED, (mesId) => {
            injectRegenButton(mesId);
            injectInfoRegenButton(mesId);
            injectManualGenButtons(mesId);
        });

        // Дополнительно вешаем на рендер сообщений юзера
        if (event_types.USER_MESSAGE_RENDERED) {
            eventSource.on(event_types.USER_MESSAGE_RENDERED, (mesId) => {
               injectManualGenButtons(mesId);
            });
        }

        // Первичный injection
        updateInjectionPrompt();

        console.log(`[${extensionName}] ✅ Готово`);

    } catch (err) {
        console.error(`[${extensionName}] ❌ Ошибка инициализации:`, err);
    }
});
