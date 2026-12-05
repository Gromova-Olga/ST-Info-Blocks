import {
    getSettings, getFolderLayout, onSettingsChange, toggleInfoBlock, toggleImageBlock,
    getImageBlockById, updateImageBlock, updateCharacter, getDisplayTheme, getQuickLauncherSettings,
} from '../core/StateManager.js';

const icon = name => `<i class="fa-solid fa-${name}" aria-hidden="true"></i>`;

export function initQuickPanel() {
    if ($('#sib-quick-panel').length) return;
    $('body').append(`
        <button type="button" id="sib-floating-btn" aria-label="Быстрая настройка сцены" aria-controls="sib-quick-panel" aria-expanded="false" title="Быстрая настройка сцены">
            ${icon('paint-brush')}
        </button>
        <section id="sib-quick-panel" aria-labelledby="sib-qp-title" hidden>
            <div class="sib-qp-header">
                <span id="sib-qp-title">${icon('sliders')} Быстрая настройка сцены</span>
                <button type="button" id="sib-qp-close" class="sib-btn-icon" aria-label="Закрыть">${icon('xmark')}</button>
            </div>
            <div id="sib-qp-content"></div>
        </section>`);

    const launcher = document.getElementById('sib-floating-btn');
    const launcherIcon = launcher.querySelector('i');
    const panel = document.getElementById('sib-quick-panel');
    const content = $('#sib-qp-content');
    const { clamp: clampLauncher } = bindDrag(launcher, launcher);
    const { clamp: clampPanel } = bindDrag(panel.querySelector('.sib-qp-header'), panel);

    function applySettings() {
        const { quickPanelTheme } = getSettings().display;
        const active = quickPanelTheme === 'sillytavern' ? 'sillytavern' : getDisplayTheme();
        panel.dataset.sibTheme = launcher.dataset.sibTheme = active;
        const { enabled, icon, opacity, size, color } = getQuickLauncherSettings();
        launcher.hidden = !enabled;
        if (!enabled) setOpen(false);
        launcherIcon.className = `fa-solid fa-${icon}`;
        launcher.style.setProperty('--sib-launcher-size', `${size}px`);
        panel.style.setProperty('--sib-quick-bottom', `${size + 40}px`);
        launcher.style.setProperty('--sib-launcher-opacity', opacity / 100);
        if (color) {
            launcher.style.setProperty('--sib-launcher-color', color);
            const rgb = color.slice(1).match(/../g).map(channel => parseInt(channel, 16) / 255);
            const [r, g, b] = rgb.map(channel => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
            launcher.style.setProperty('--sib-launcher-ink', r * 0.2126 + g * 0.7152 + b * 0.0722 > 0.179 ? '#000' : '#fff');
        } else {
            launcher.style.removeProperty('--sib-launcher-color');
            launcher.style.removeProperty('--sib-launcher-ink');
        }
        clampLauncher();
    }

    function render() {
        const scroll = content.scrollTop();
        const open = new Map(content.find('details').toArray().map(node => [$(node).data('key'), node.open]));
        const focus = content[0].contains(document.activeElement) ? $(document.activeElement).data('focusKey') : undefined;
        const context = {
            open,
            characters: getFolderLayout('characters'),
            environments: getFolderLayout('environments'),
        };
        content.empty().append(
            buildSection('Инфоблоки', 'infoBlocks', getFolderLayout('infoBlocks'), open, block => buildBlockToggle('info', block, toggleInfoBlock)),
            buildSection('Картинки', 'imageBlocks', getFolderLayout('imageBlocks'), open, block => buildImageBlock(block, context)),
        ).scrollTop(scroll);
        if (focus !== undefined) {
            content.find('input, summary').filter(function () { return $(this).data('focusKey') === focus; })[0]?.focus({ preventScroll: true });
        }
        clampPanel();
    }

    function setOpen(open) {
        if (launcher.hidden) open = false;
        panel.hidden = !open;
        launcher.setAttribute('aria-expanded', String(open));
        if (open) render();
    }

    launcher.addEventListener('click', () => setOpen(panel.hidden));
    $('#sib-qp-close').on('click', () => { setOpen(false); launcher.focus(); });
    $(panel).on('keydown', event => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        setOpen(false);
        launcher.focus();
    });
    window.addEventListener('resize', () => { clampLauncher(); clampPanel(); });
    onSettingsChange(() => {
        applySettings();
        if (!panel.hidden) render();
    });
    applySettings();
}

function buildSection(title, key, { groups, items }, open, renderRow) {
    const section = $('<section class="sib-qp-section"><h3 class="sib-qp-section-title"></h3></section>');
    section.find('h3').text(title);
    if (!items.length) section.append($('<p class="sib-muted">').text('Нет элементов'));
    for (const [folder, entries] of groups) {
        if (!entries.length) continue;
        const rows = $('<div class="sib-qp-group-cnt">').append(entries.map(renderRow));
        if (folder) {
            section.append(disclosure([key, 'folder', folder], folder, rows, open, 'folder'));
        } else {
            section.append($('<div class="sib-qp-unfiled">').append(
                $('<div class="sib-qp-unfiled-title">').append(icon('inbox'), $('<span>').text('Без папки')), rows,
            ));
        }
    }
    return section;
}

function disclosure(key, label, content, open, symbol = 'chevron-right') {
    const id = JSON.stringify(key);
    const details = $('<details class="sib-qp-group">').data('key', id).prop('open', open.get(id) ?? false);
    const header = $('<summary class="sib-qp-group-hdr">').data('focusKey', id).append(icon(symbol), $('<span>').text(label));
    return details.append(header, content);
}

function buildBlockToggle(kind, block, toggle) {
    const row = $('<label class="sib-qp-block-header"><span class="sib-toggle-wrap"><input type="checkbox"><span class="sib-toggle-slider"></span></span><span class="sib-qp-block-name"></span></label>');
    row.find('.sib-qp-block-name').text(block.name);
    row.find('input').data('focusKey', JSON.stringify([kind, block.id])).prop('checked', !!block.enabled).on('change', () => toggle(block.id));
    return row;
}

function buildImageBlock(block, { open, characters, environments }) {
    const pickers = $('<div class="sib-qp-pickers">').append(
        buildSection('Персонажи', [block.id, 'characters'], characters, open,
            character => buildSceneRow(block, character, 'characterIds', open)),
        buildSection('Окружение', [block.id, 'environments'], environments, open,
            location => buildSceneRow(block, location, 'environmentIds', open)),
    );
    return $('<div class="sib-qp-block">').append(
        buildBlockToggle('image', block, toggleImageBlock),
        disclosure(['scene', block.id], 'Состав сцены', pickers, open),
    );
}

function buildSceneRow(block, item, field, open) {
    const row = $('<div class="sib-qp-scene-row">');
    const label = $('<label class="sib-img-char-pick-row"><input type="checkbox"><span></span></label>');
    label.find('span').text(item.name);
    label.find('input').data('focusKey', JSON.stringify([block.id, field, item.id]))
        .prop('checked', block[field]?.includes(item.id) ?? false).on('change', function () {
            const current = getImageBlockById(block.id);
            if (!current) return;
            const ids = new Set(current[field] ?? []);
            if (this.checked) ids.add(item.id);
            else ids.delete(item.id);
            updateImageBlock(block.id, { [field]: [...ids] });
        });
    row.append(label);
    if (field === 'characterIds' && item.outfits?.length) {
        const choices = $('<div class="sib-qp-group-cnt">');
        const selected = item.outfits.find(outfit => outfit.id === item.activeOutfitId) ?? item.outfits[0];
        const radioGroup = JSON.stringify(['sib-qp-outfits', block.id, item.id]);
        for (const outfit of item.outfits) {
            const choice = $('<label class="sib-img-char-pick-row"><input type="radio"><span></span></label>');
            choice.find('span').text(outfit.name);
            choice.find('input').attr('name', radioGroup).data('focusKey', JSON.stringify([radioGroup, outfit.id]))
                .prop('checked', outfit === selected).on('change', () => updateCharacter(item.id, { activeOutfitId: outfit.id }));
            choices.append(choice);
        }
        row.append(disclosure(['outfits', block.id, item.id], 'Аутфиты', choices, open, 'shirt'));
    }
    return row;
}

function bindDrag(handle, target) {
    let gesture;
    let suppressClick = false;

    function place(x, y) {
        target.style.left = `${Math.max(0, Math.min(x, window.innerWidth - target.offsetWidth))}px`;
        target.style.top = `${Math.max(0, Math.min(y, window.innerHeight - target.offsetHeight))}px`;
        target.style.right = target.style.bottom = 'auto';
    }

    handle.addEventListener('pointerdown', event => {
        if (gesture || event.button !== 0 || !event.isPrimary || event.target.closest('#sib-qp-close')) return;
        suppressClick = false;
        const { left, top } = target.getBoundingClientRect();
        gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, left, top };
        handle.setPointerCapture(event.pointerId);
    });
    handle.addEventListener('pointermove', event => {
        if (event.pointerId !== gesture?.id) return;
        const dx = event.clientX - gesture.x;
        const dy = event.clientY - gesture.y;
        if (!suppressClick && Math.hypot(dx, dy) <= 5) return;
        suppressClick = true;
        place(gesture.left + dx, gesture.top + dy);
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        handle.addEventListener(type, event => { if (event.pointerId === gesture?.id) gesture = undefined; });
    }
    handle.addEventListener('click', event => {
        if (!suppressClick || event.detail === 0 || event.target.closest('#sib-qp-close')) return;
        event.stopImmediatePropagation();
        event.preventDefault();
    }, true);

    return { clamp() {
        if (target.hidden || !target.style.left) return;
        const { left, top } = target.getBoundingClientRect();
        place(left, top);
    } };
}
