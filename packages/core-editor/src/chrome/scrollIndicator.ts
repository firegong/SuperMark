/**
 * Auto-hiding overlay scroll indicator for scrollable panes (Editor, Preview, Sidebar).
 * Hidden at rest so the canvas stays clean; fades in while scrolling to show exact viewport
 * position and supports direct pointer/touch scrubbing on the thumb.
 */

const attachedCleanups = new WeakMap<HTMLElement, () => void>();
const FADE_DELAY_MS = 900;
const MIN_THUMB_HEIGHT = 28;

export function attachOverlayScrollIndicator(scroller: HTMLElement): () => void {
  const existing = attachedCleanups.get(scroller);
  if (existing !== undefined) {
    return existing;
  }

  const host = scroller.parentElement ?? scroller;
  scroller.classList.add('markedit-has-overlay-scrollbar');

  let restoredPosition = false;
  if (typeof getComputedStyle === 'function') {
    const pos = getComputedStyle(host).position;
    if (pos === '' || pos === 'static') {
      host.style.position = 'relative';
      restoredPosition = true;
    }
  }

  const track = document.createElement('div');
  track.className = 'markedit-overlay-scrollbar';
  track.setAttribute('aria-hidden', 'true');

  const thumb = document.createElement('div');
  thumb.className = 'markedit-overlay-scrollbar-thumb';
  track.appendChild(thumb);
  host.appendChild(track);

  let fadeTimer: ReturnType<typeof setTimeout> | null = null;
  let dragging = false;
  let dragStartY = 0;
  let dragStartScrollTop = 0;

  const scheduleHide = () => {
    if (fadeTimer !== null) {
      clearTimeout(fadeTimer);
    }
    fadeTimer = setTimeout(() => {
      fadeTimer = null;
      if (!dragging) {
        track.classList.remove('is-visible');
      }
    }, FADE_DELAY_MS);
  };

  const updateIndicator = (reveal: boolean) => {
    const scrollHeight = scroller.scrollHeight;
    const clientHeight = scroller.clientHeight;
    const maxScroll = scrollHeight - clientHeight;
    if (maxScroll <= 2 || clientHeight <= 0) {
      track.classList.remove('is-visible');
      return;
    }

    const trackHeight = Math.max(track.clientHeight, clientHeight - 8, MIN_THUMB_HEIGHT);
    const thumbHeight = Math.max(
      MIN_THUMB_HEIGHT,
      Math.min(trackHeight, Math.round((clientHeight / scrollHeight) * trackHeight)),
    );
    const progress = Math.max(0, Math.min(1, scroller.scrollTop / maxScroll));
    const thumbTop = Math.round(progress * Math.max(0, trackHeight - thumbHeight));

    thumb.style.height = `${thumbHeight}px`;
    thumb.style.transform = `translateY(${thumbTop}px)`;

    if (reveal) {
      track.classList.add('is-visible');
      scheduleHide();
    }
  };

  const onScroll = () => {
    updateIndicator(true);
  };

  const onPointerDown = (event: PointerEvent) => {
    const maxScroll = scroller.scrollHeight - scroller.clientHeight;
    if (maxScroll <= 2) return;
    dragging = true;
    dragStartY = event.clientY;
    dragStartScrollTop = scroller.scrollTop;
    track.classList.add('is-visible', 'is-dragging');
    if (fadeTimer !== null) {
      clearTimeout(fadeTimer);
      fadeTimer = null;
    }
    if (typeof thumb.setPointerCapture === 'function') {
      try {
        thumb.setPointerCapture(event.pointerId);
      } catch {
        // ignore synthetic pointer events
      }
    }
    event.preventDefault();
    event.stopPropagation();
  };

  const onPointerMove = (event: PointerEvent) => {
    if (!dragging) return;
    const scrollHeight = scroller.scrollHeight;
    const clientHeight = scroller.clientHeight;
    const maxScroll = scrollHeight - clientHeight;
    if (maxScroll <= 2) return;
    const trackHeight = Math.max(track.clientHeight, clientHeight - 8, MIN_THUMB_HEIGHT);
    const thumbHeight = Math.max(
      MIN_THUMB_HEIGHT,
      Math.min(trackHeight, Math.round((clientHeight / scrollHeight) * trackHeight)),
    );
    const movableTrack = Math.max(1, trackHeight - thumbHeight);
    const deltaY = event.clientY - dragStartY;
    const nextScrollTop = Math.max(0, Math.min(maxScroll, dragStartScrollTop + (deltaY / movableTrack) * maxScroll));
    scroller.scrollTop = nextScrollTop;
    updateIndicator(true);
  };

  const endDrag = () => {
    if (!dragging) return;
    dragging = false;
    track.classList.remove('is-dragging');
    scheduleHide();
  };

  scroller.addEventListener('scroll', onScroll, { passive: true });
  thumb.addEventListener('pointerdown', onPointerDown);
  thumb.addEventListener('pointermove', onPointerMove);
  thumb.addEventListener('pointerup', endDrag);
  thumb.addEventListener('pointercancel', endDrag);

  const cleanup = () => {
    if (fadeTimer !== null) {
      clearTimeout(fadeTimer);
      fadeTimer = null;
    }
    scroller.removeEventListener('scroll', onScroll);
    thumb.removeEventListener('pointerdown', onPointerDown);
    thumb.removeEventListener('pointermove', onPointerMove);
    thumb.removeEventListener('pointerup', endDrag);
    thumb.removeEventListener('pointercancel', endDrag);
    scroller.classList.remove('markedit-has-overlay-scrollbar');
    track.remove();
    if (restoredPosition) {
      host.style.position = '';
    }
    attachedCleanups.delete(scroller);
  };

  attachedCleanups.set(scroller, cleanup);
  return cleanup;
}
