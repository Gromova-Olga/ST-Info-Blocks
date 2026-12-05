// api/ImageBlockApiService.js

import { proxies, chat_completion_sources } from '../../../../openai.js';
import { chat } from '../../../../../script.js';

const { getRequestHeaders, extensionSettings } = SillyTavern.getContext();

export const ImageBlockApiService = {

    getProfile(profileName) {
        const profiles = extensionSettings.connectionManager?.profiles || [];
        if (!profileName) return null;
        return profiles.find(p => p.name === profileName) || null;
    },

    getChatCompletionSource(apiName) {
        if (apiName === 'google')     return chat_completion_sources.MAKERSUITE;
        if (apiName === 'claude')     return chat_completion_sources.CLAUDE;
        if (apiName === 'openrouter') return chat_completion_sources.OPENROUTER;
        return apiName;
    },

    /**
     * Собирает последние N сообщений из массива chat (чистый текст + promptOnly регулярки)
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

    extractText(data) {
        if (data.choices?.[0]?.message?.content) return data.choices[0].message.content.trim();
        if (data.candidates?.[0]?.content?.parts?.[0]?.text) return data.candidates[0].content.parts[0].text.trim();
        if (data.content?.[0]?.text) return data.content[0].text.trim();
        if (typeof data.content === 'string') return data.content.trim();
        throw new Error('Не удалось извлечь текст из ответа API.');
    },

    /**
     * Основной метод: отправляет запрос и возвращает сгенерированный промт картинки (plain text)
     *
     * @param {Object} block  — объект блока из StateManager
     * @param {string} charactersStr — подготовленная строка персонажей
     * @returns {Promise<string>}
     */
    async generate(block, charactersStr, targetMesId) {
        const profile = this.getProfile(block.profile);
        if (!profile) throw new Error(`Профиль "${block.profile}" не найден`);

        const ccSource = this.getChatCompletionSource(profile.api);
        
        // Передаем targetMesId
        const contextMessages = this.buildContextMessages(block.contextMessages ?? 6, targetMesId);

        // 1. Берем инструкцию и подставляем персонажей, если там есть тег
        let instruction = (block.promptInstruction || '').replace(/\{\{characters\}\}/g, charactersStr);
        
        // 2. Берем HTML шаблон
        const htmlTemplate = block.htmlTemplate || '';

        // 3. Формируем единый промт из трех блоков
        const combinedPrompt = `[INSTRUCTION]
            ${instruction}

            [ACTIVE CHARACTERS]
            ${charactersStr}

            [EXPECTED OUTPUT HTML TEMPLATE]
            Follow this HTML structure exactly for your output:
            ${htmlTemplate}
            [/INSTRUCTION]`;

        // 4. Отправляем в сообщения
        const messages = [
            { role: 'user', content: combinedPrompt },
            ...contextMessages,
            { role: 'user', content: 'Generate the response following the exact instructions and the HTML template provided above.' }
        ];

        const generateData = {
            messages,

            temperature: block.temperature ?? 0.7,
            max_tokens:  block.maxTokens   ?? 400,
            stream: false,
            chat_completion_source: ccSource,
            use_sysprompt: false,
        };

        if (profile.model?.trim())        generateData.model        = profile.model;
        if (profile.model_custom?.trim()) generateData.model_custom = profile.model_custom;

        const proxy = proxies.find(p => p.name === profile.proxy);
        if (proxy?.url) {
            generateData.reverse_proxy = proxy.url;
            generateData.proxy_password = proxy.password || '';
        }

        if (profile.api === 'custom' && profile['api-url']) {
            generateData.custom_url    = profile['api-url'];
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

        if (data.error) {
            const errMsg = typeof data.error === 'string' ? data.error : (data.error.message || JSON.stringify(data.error));
            throw new Error(errMsg);
        }
        if (!data.choices && !data.candidates && !data.content) {
            throw new Error('Пустой ответ от API');
        }

        return this.extractText(data);
    }
};
