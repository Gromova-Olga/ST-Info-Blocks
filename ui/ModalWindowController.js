export const mobileWindow = window.matchMedia('(max-width: 768px)');

const SIZE_KEY = 'ST-Info-Blocks:modal-size';
const MIN_WIDTH = 480;
const MIN_HEIGHT = 400;

function clamp(value, lower, upper) {
    return Math.max(lower, Math.min(value, upper));
}

export function createModalWindowController(modal) {
    const overlay = modal.parentElement;
    const header = modal.querySelector('#sib-modal-header');
    let preferredSize;
    let position;
    let gesture;

    try {
        const size = JSON.parse(localStorage.getItem(SIZE_KEY));
        if (Number.isFinite(size?.width) && Number.isFinite(size?.height) && size.width > 0 && size.height > 0) {
            preferredSize = size;
        }
    } catch {
        // The window still works when browser storage is unavailable.
    }

    function viewport() {
        return { width: overlay.clientWidth, height: overlay.clientHeight };
    }

    function apply({ x, y, width, height }) {
        modal.style.setProperty('--sib-window-x', `${x}px`);
        modal.style.setProperty('--sib-window-y', `${y}px`);
        modal.style.setProperty('--sib-window-width', `${width}px`);
        modal.style.setProperty('--sib-window-height', `${height}px`);
    }

    function sync() {
        if (overlay.hidden || mobileWindow.matches) return;
        const screen = viewport();
        const width = clamp(preferredSize?.width ?? Math.round(Math.min(1080, screen.width * 0.94)), MIN_WIDTH, screen.width);
        const height = clamp(preferredSize?.height ?? Math.round(Math.min(820, screen.height * 0.9)), Math.min(MIN_HEIGHT, screen.height), screen.height);
        const x = clamp(position?.x ?? Math.round((screen.width - width) / 2), 0, screen.width - width);
        const y = clamp(position?.y ?? Math.round((screen.height - height) / 2), 0, screen.height - height);
        apply({ x, y, width, height });
    }

    modal.addEventListener('pointerdown', event => {
        if (mobileWindow.matches || gesture || !event.isPrimary || event.button !== 0) return;
        const handle = event.target.closest('[data-sib-resize]');
        const onHeader = header.contains(event.target) && !event.target.closest('button, a, input, select, textarea, [role="button"]');
        if (!handle && !onHeader) return;

        const surface = handle ?? header;
        gesture = {
            id: event.pointerId, surface, mode: handle?.dataset.sibResize ?? 'move',
            startX: event.clientX, startY: event.clientY, initial: modal.getBoundingClientRect(),
        };
        event.preventDefault();
        surface.setPointerCapture(event.pointerId);
        overlay.dataset.sibWindowGesture = gesture.mode;
    });

    modal.addEventListener('pointermove', event => {
        if (gesture?.id !== event.pointerId || mobileWindow.matches) return;
        const { mode, initial, startX, startY } = gesture;
        const dx = Math.round(event.clientX - startX);
        const dy = Math.round(event.clientY - startY);
        const screen = viewport();
        let { x, y, width, height } = initial;
        if (mode === 'move') {
            x = clamp(x + dx, 0, screen.width - width);
            y = clamp(y + dy, 0, screen.height - height);
        } else {
            if (mode.includes('e')) width = clamp(width + dx, MIN_WIDTH, screen.width - x);
            if (mode.includes('s')) height = clamp(height + dy, Math.min(MIN_HEIGHT, screen.height), screen.height - y);
        }
        if (x === initial.x && y === initial.y && width === initial.width && height === initial.height && !gesture.current) return;
        gesture.current = { x, y, width, height };
        apply(gesture.current);
    });

    function finish() {
        if (!gesture) return false;
        const { surface, id, mode, current, initial } = gesture;
        gesture = undefined;
        delete overlay.dataset.sibWindowGesture;
        if (surface.hasPointerCapture(id)) surface.releasePointerCapture(id);
        if (!current) return true;
        const { x, y, width, height } = current;
        position = { x, y };
        if (mode !== 'move' && (width !== initial.width || height !== initial.height)) {
            preferredSize = { width: Math.round(width), height: Math.round(height) };
            try {
                localStorage.setItem(SIZE_KEY, JSON.stringify(preferredSize));
            } catch {
                // Keep the size in memory for this session.
            }
        }
        return true;
    }

    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        modal.addEventListener(type, event => {
            if (event.pointerId === gesture?.id && event.target === gesture.surface) finish();
        });
    }
    window.addEventListener('blur', finish);
    window.addEventListener('resize', () => {
        finish();
        sync();
    });
    // Some engines dispatch resize before updating the media query or overlay layout.
    mobileWindow.addEventListener('change', sync);
    new ResizeObserver(sync).observe(overlay);

    return { sync, finish };
}
