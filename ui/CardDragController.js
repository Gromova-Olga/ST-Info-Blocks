const HOLD_MS = 380;
const MOVE_THRESHOLD = 5;
const TOUCH_SLOP = 9;
const SCROLL_EDGE = 44;

export function createCardDragController(root, { onStart, onEnd, onDrop }) {
    const cards = new WeakMap();
    let gesture;
    let suppressClick = false;
    let frame = 0;
    let lastFrameTime;

    root.addEventListener('pointerdown', event => {
        if (gesture || !event.isPrimary || event.button !== 0) return;
        suppressClick = false;
        const surface = event.target.closest('.sib-card-edit, .sib-drag-handle');
        const card = surface?.closest('.sib-block-item');
        if (!card || !cards.has(card)) return;
        gesture = {
            id: event.pointerId, card, surface, item: cards.get(card), touch: event.pointerType === 'touch',
            startX: event.clientX, startY: event.clientY, x: event.clientX, y: event.clientY,
        };
        if (gesture.touch) gesture.timer = setTimeout(activate, HOLD_MS);
    });

    document.addEventListener('pointermove', event => {
        if (gesture?.id !== event.pointerId) return;
        updatePosition(event);
        if (gesture.ghost) {
            event.preventDefault();
            return;
        }
        const distance = Math.hypot(gesture.x - gesture.startX, gesture.y - gesture.startY);
        if (gesture.touch) {
            if (distance > TOUCH_SLOP) cancel();
        } else if (distance > MOVE_THRESHOLD) {
            event.preventDefault();
            activate();
        }
    }, { passive: false });

    document.addEventListener('pointerup', event => {
        if (gesture?.id !== event.pointerId) return;
        if (!gesture.ghost) return cancel();
        updatePosition(event);
        const { item, x, y, startX, startY } = gesture;
        // A stationary long press must not drop into the panel that just appeared.
        const target = Math.hypot(x - startX, y - startY) > MOVE_THRESHOLD
            ? findTarget(document.elementFromPoint(x, y))
            : undefined;
        cancel();
        if (target) onDrop(item, target);
    });

    const cancelPointer = event => {
        if (gesture?.id === event.pointerId) cancel();
    };
    document.addEventListener('pointercancel', cancelPointer);
    root.addEventListener('lostpointercapture', event => {
        if (event.target === gesture?.surface) cancelPointer(event);
    });
    window.addEventListener('blur', cancel);

    // touch-action is resolved at pointerdown. Leave native panning available until
    // the hold succeeds; then prevent the first (and subsequent) touch moves.
    document.addEventListener('touchmove', event => {
        if (gesture?.touch && gesture.ghost && event.cancelable) event.preventDefault();
    }, { capture: true, passive: false });

    root.addEventListener('contextmenu', event => {
        if (gesture?.touch) event.preventDefault();
    });
    root.addEventListener('click', event => {
        if (!suppressClick || event.detail === 0) return;
        suppressClick = false;
        event.preventDefault();
        event.stopImmediatePropagation();
    }, true);

    function updatePosition(event) {
        gesture.x = event.clientX;
        gesture.y = event.clientY;
    }

    function activate() {
        if (!gesture?.card.isConnected || !gesture.card.getClientRects().length) return cancel();
        const { card, surface, x, y, item, touch, id } = gesture;
        const bounds = card.getBoundingClientRect();
        const ghost = document.createElement('div');
        ghost.className = 'sib-drag-ghost';
        ghost.setAttribute('aria-hidden', 'true');
        ghost.textContent = item.name;
        ghost.style.width = `${Math.min(300, bounds.width)}px`;
        gesture.ghost = ghost;
        gesture.offsetX = Math.min(Math.max(14, x - bounds.left), Math.min(300, bounds.width) - 14);
        gesture.offsetY = Math.min(Math.max(12, y - bounds.top), 28);
        suppressClick = true;
        card.classList.add('sib-card-dragging');
        root.classList.add('sib-drag-active');
        root.append(ghost);
        surface.setPointerCapture(id);
        if (touch) navigator.vibrate?.(30);
        onStart(item);
        paint();
        frame = requestAnimationFrame(tick);
    }

    function findTarget(hit) {
        const zone = hit?.closest('[data-sib-drop-folder]');
        if (!zone || !root.contains(zone)) return;
        const folder = zone.dataset.sibDropFolder;
        if (!zone.matches('.sib-folder-group')) {
            if (folder !== gesture.item.folder) return { folder, zone };
            return;
        }

        const siblings = [...zone.children].filter(card => card !== gesture.card && cards.has(card));
        const before = siblings.find(card => {
            const box = card.getBoundingClientRect();
            return gesture.y < box.top + box.height / 2;
        });
        const anchor = before ?? siblings.at(-1);
        if (anchor) return { folder, zone, anchor, anchorId: cards.get(anchor).id, after: !before };
        if (folder !== gesture.item.folder) return { folder, zone };
    }

    function paint() {
        const { x, y, ghost, offsetX, offsetY } = gesture;
        ghost.style.transform = `translate3d(${x - offsetX}px, ${y - offsetY}px, 0)`;
        const hit = document.elementFromPoint(x, y);
        const target = findTarget(hit);
        const marker = target?.anchor ?? target?.zone;
        const markerClass = target?.anchor ? (target.after ? 'sib-insert-after' : 'sib-insert-before') : 'sib-drop-active';
        if (marker !== gesture.marker || markerClass !== gesture.markerClass) {
            gesture.marker?.classList.remove(gesture.markerClass);
            marker?.classList.add(markerClass);
            gesture.marker = marker;
            gesture.markerClass = markerClass;
        }
        return hit;
    }

    function tick(time) {
        const hit = paint();
        const scroller = hit?.closest('.sib-block-list-scroll, #sib-sidebar-content, #sib-drag-folders');
        if (scroller && root.contains(scroller) && scroller.scrollHeight > scroller.clientHeight) {
            const { top, bottom, height } = scroller.getBoundingClientRect();
            const edge = Math.min(SCROLL_EDGE, height / 3);
            const y = gesture.y;
            const speed = Math.max(0, 1 - (bottom - y) / edge) - Math.max(0, 1 - (y - top) / edge);
            if (speed) scroller.scrollTop += speed * Math.min(time - (lastFrameTime ?? time), 32) * 0.65;
        }
        lastFrameTime = time;
        frame = requestAnimationFrame(tick);
    }

    function cancel() {
        if (!gesture) return false;
        const { id, timer, card, surface, ghost, marker, markerClass } = gesture;
        gesture = undefined;
        clearTimeout(timer);
        if (!ghost) return false;
        cancelAnimationFrame(frame);
        lastFrameTime = undefined;
        if (surface.hasPointerCapture(id)) surface.releasePointerCapture(id);
        marker?.classList.remove(markerClass);
        card.classList.remove('sib-card-dragging');
        root.classList.remove('sib-drag-active');
        ghost.remove();
        onEnd();
        return true;
    }

    return { cancel, registerCard: (card, item) => cards.set(card, item) };
}
