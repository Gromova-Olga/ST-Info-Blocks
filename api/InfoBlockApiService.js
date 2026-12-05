// api/InfoBlockApiService.js

/**
 * Сервис отправки AI-запросов для инфоблоков.
 * Паттерн взят из NarrativeApiService (ST-Narrative-HUD).
 */

import { proxies, chat_completion_sources } from '../../../../openai.js';
import { chat } from '../../../../../script.js';

const { getRequestHeaders, extensionSettings } = SillyTavern.getContext();

export const InfoBlockApiService = {

    /**
     * Ищет профиль подключения по имени в Connection Manager ST
     */
    getProfile(profileName) {
        const profiles = extensionSettings.connectionManager?.profiles || [];
        if (!profileName) return null;
        return profiles.find(p => p.name === profileName) || null;
    },

    /**
     * Маппит api-тип профиля в chat_completion_source ST
     */
    getChatCompletionSource(apiName) {
        if (apiName === 'google')     return chat_completion_sources.MAKERSUITE;
        if (apiName === 'claude')     return chat_completion_sources.CLAUDE;
        if (apiName === 'openrouter') return chat_completion_sources.OPENROUTER;
        return apiName; // 'openai', 'custom', и т.д.
    },

    /**
     * Собирает последние N сообщений из массива chat (чистый текст + promptOnly регулярки)
     * @param {number} count
     * @param {number|string|null} targetMesId
     * @returns {Array<{role: string, content: string}>}
     */
    buildContextMessages(count = 10, targetMesId = null) {
        const messages = [];
        if (!Array.isArray(chat) || !chat.length) return messages;

        let endIndex = chat.length - 1;
        if (targetMesId !== null && targetMesId !== undefined) {
            const parsedId = parseInt(targetMesId, 10);
            if (!isNaN(parsedId) && parsedId >= 0 && parsedId < chat.length) {
                endIndex = parsedId;
            }
        }

        const startIndex = Math.max(0, endIndex - Math.min(count, 30) + 1);
        const sliced = chat.slice(startIndex, endIndex + 1);

        const ctx = SillyTavern.getContext();

        for (const msg of sliced) {
            if (!msg || msg.is_system) continue;

            let text = msg.mes || '';

            // 1. Отрезаем хвосты от ST-Info-Blocks
            text = text.replace(/<!-- sib-img-processed -->[\s\S]*$/g, '');
            text = text.replace(/<!-- sib-info-processed -->[\s\S]*$/g, '');
            text = text.replace(/<!-- sib-processed -->[\s\S]*$/g, '');

            // 2. Вырезаем блок трекера 〔slot:...〕 напрямую + прогоняем prompt-регулярки, если метод есть в контексте
            text = text.replace(/〔slot:[^〕\r\n]*〕(?:\r?\n)?/g, '');
            if (typeof ctx.getRegexedString === 'function') {
                const placement = msg.is_user ? 1 : 2;
                text = ctx.getRegexedString(text, placement, { isPrompt: true });
            }

            // 3. Дочищаем чужие HUD-теги
            text = text.replace(/\[(NHUD|HUD_CORE|HUD_PROG|HUD_CUSTOM)\][\s\S]*?\[\/\1\]/gi, '').trim();

            if (text) {
                messages.push({ role: msg.is_user ? 'user' : 'assistant', content: text });
            }
        }

        return messages;
    },

    /**
     * Извлекает текст из ответа API (железобетонный парсер)
     */
    extractText(data) {
        // OpenAI / OpenRouter формат
        if (data.choices?.[0]?.message?.content) return data.choices[0].message.content.trim();
        // Google MakerSuite формат
        if (data.candidates?.[0]?.content?.parts?.[0]?.text) return data.candidates[0].content.parts[0].text.trim();
        // Claude / Anthropic формат
        if (data.content?.[0]?.text) return data.content[0].text.trim();
        // Фоллбэк на всякий случай
        if (typeof data.content === 'string') return data.content.trim();
        
        throw new Error("Не удалось извлечь текст из ответа API. Проверьте формат логов.");
    },

    /**
     * Основной метод: отправляет запрос блока и возвращает HTML-ответ
     *
     * @param {Object} block - объект блока из StateManager
     * @param {number|string|null} targetMesId
     * @returns {Promise<string>} HTML от AI
     */
    async generate(block, targetMesId) {
        const profile = this.getProfile(block.profile);
        if (!profile) throw new Error(`Профиль "${block.profile}" не найден`);

        const ccSource = this.getChatCompletionSource(profile.api);
        
        // Передаем targetMesId в сборщик контекста
        const contextMessages = this.buildContextMessages(block.contextMessages ?? 10, targetMesId);

        const messages = [
            { role: 'user', content: `[INSTRUCTION]\n${block.prompt}\n[/INSTRUCTION]` },
            ...contextMessages,
            { role: 'user', content: 'Заполни шаблон на основе сообщений выше. Верни только HTML.' }
        ];

        const generateData = {
            messages,
            temperature: block.temperature ?? 0.7,
            max_tokens:  block.maxTokens   ?? 800,
            stream: false,
            chat_completion_source: ccSource,
            use_sysprompt: false,
        };

        if (profile.model?.trim()) generateData.model = profile.model;
        if (profile.model_custom?.trim()) generateData.model_custom = profile.model_custom;

        const proxy = proxies.find(p => p.name === profile.proxy);
        if (proxy?.url) {
            generateData.reverse_proxy = proxy.url;
            generateData.proxy_password = proxy.password || '';
        }

        if (profile.api === 'custom' && profile['api-url']) {
            generateData.custom_url = profile['api-url'];
            generateData.reverse_proxy = profile['api-url'];
        }

        const response = await fetch('/api/backends/chat-completions/generate', {
            method: 'POST',
            headers: getRequestHeaders(),
            body: JSON.stringify(generateData),
        });

        if (!response.ok) {
            const errText = await response.text();
            throw new Error(`HTTP ${response.status}: ${errText.substring(0, 100)}`);
        }

        const data = await response.json();
        
        // ЖЕСТКИЙ ПАРСИНГ ОШИБОК API
        if (data.error) {
            const errMsg = typeof data.error === 'string' ? data.error : (data.error.message || JSON.stringify(data.error));
            throw new Error(errMsg);
        }
        if (!data.choices && !data.candidates && !data.content) {
            throw new Error("Пустой ответ от API (возможно, ошибка модели)");
        }

        return this.extractText(data);
    }
};
