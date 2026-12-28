/**
 * Drag to rearrange, for touch and mouse. The picked-up row floats under the
 * finger while the others slide aside; React only hears about it on drop.
 * The rows are moved with transforms, so a drag costs no rendering.
 *
 * Markup: the container is `position: relative`, its rows are direct children
 * with `data-sort-id`. Trees also set `data-depth`, `data-parent`,
 * `data-has-children` and `data-expanded`. Anything with `data-no-drag` keeps
 * its own gestures. A note can be dropped on any `data-drop-folder` or
 * `data-drop-tray` element on the page.
 */

export type ListDrop = { into: string } | { index: number; depth: 0 | 1 };

export type DragListConfig = {
  /** "list" is one column, "wrap" flows like text, "tree" has one level inside. */
  layout: "list" | "wrap" | "tree";
  /** Whether rows can be dropped on folders elsewhere on the page. */
  dropsOnFolders?: boolean;
  canStart?: (row: HTMLElement) => boolean;
  canDropOn?: (id: string, target: HTMLElement) => boolean;
  onStart?: (id: string, touch: boolean) => void;
  /** Must update the page before returning (flushSync), or the rows flash. */
  onReorder: (id: string, drop: ListDrop) => void;
  onDropOn?: (id: string, target: HTMLElement) => void;
  /** Held by touch and let go without moving. */
  onHold?: (id: string, point: { clientX: number; clientY: number }) => void;
  onEnd?: () => void;
};

/** Sent to a drop target that a note has been held over for a moment. */
export const DRAG_DWELL_EVENT = "paperbrain-drag-dwell";

const HOLD_MS = 250;
const TOUCH_SLOP = 8;
const MOUSE_SLOP = 4;
const NEST_MS = 180;
const DWELL_MS = 600;
const INDENT = 12;
const EDGE = 64;
const MAX_SCROLL_SPEED = 900;
const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
const SHIFT = `transform 220ms ${EASE}`;
const DROP_TARGETS = "[data-drop-folder], [data-drop-tray]";

type Press = {
  item: HTMLElement;
  id: string;
  touchId: number | null;
  startX: number;
  startY: number;
  x: number;
  y: number;
  timer: number;
};

type Drag = Press & {
  overlay: HTMLElement;
  rect: DOMRect;
  /** Index the row came from, among the other rows. */
  home: number;
  homeDepth: 0 | 1;
  gap: number;
  depth: 0 | 1;
  moved: boolean;
  /** Folder row the dragged folder would go into. */
  into: HTMLElement | null;
  nestCandidate: { row: HTMLElement; since: number } | null;
  target: { element: HTMLElement; since: number; dwelt: boolean } | null;
  frame: number;
  lastFrame: number;
};

type Point = { x: number; y: number };

const reducedMotion = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function scrollParent(from: Element | null): HTMLElement | null {
  for (let el = from; el instanceof HTMLElement; el = el.parentElement) {
    if (
      el.scrollHeight > el.clientHeight + 1 &&
      /auto|scroll/.test(getComputedStyle(el).overflowY)
    ) {
      return el;
    }
  }
  return null;
}

/** Resolves when React has changed the rows, before the change is painted. */
function nextChange(container: HTMLElement, timeout: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      observer.disconnect();
      window.clearTimeout(timer);
      resolve();
    };
    const observer = new MutationObserver(done);
    observer.observe(container, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    const timer = window.setTimeout(done, timeout);
  });
}

export function attachDragList(
  container: HTMLElement,
  getConfig: () => DragListConfig
): () => void {
  let press: Press | null = null;
  let drag: Drag | null = null;
  let settling = false;

  const rows = () =>
    [...container.children].filter(
      (el): el is HTMLElement => el instanceof HTMLElement && Boolean(el.dataset.sortId)
    );
  const spacing = () => parseFloat(getComputedStyle(container).rowGap) || 0;

  // ---- Where things go ----------------------------------------------------

  /** One column: positions as if the dragged row were not there. */
  function column(d: Drag, others: HTMLElement[]) {
    const gapPx = spacing();
    const size = d.item.offsetHeight + gapPx;
    const top = (i: number) => others[i].offsetTop - (i >= d.home ? size : 0);
    const slot = (i: number) => {
      if (i < others.length) return top(i);
      const last = others.length - 1;
      return last < 0 ? d.item.offsetTop : top(last) + others[last].offsetHeight + gapPx;
    };
    return { size, top, slot };
  }

  function placeInColumn(d: Drag, others: HTMLElement[], tree: boolean) {
    const { size, top, slot } = column(d, others);
    const height = d.item.offsetHeight;
    const centre =
      d.rect.top + (d.y - d.startY) + height / 2 - container.getBoundingClientRect().top;
    const hasChildren = Boolean(d.item.dataset.hasChildren);

    // A folder with subfolders can't go inside another one
    const allowed = (i: number) =>
      !tree || !hasChildren || i >= others.length || others[i].dataset.depth === "0";
    const accepts = (row: HTMLElement | undefined) =>
      tree &&
      !hasChildren &&
      row?.dataset.depth === "0" &&
      !row.dataset.expanded &&
      row.dataset.sortId !== d.item.dataset.parent;

    for (;;) {
      let next = d.gap + 1;
      while (next <= others.length && !allowed(next)) next++;
      if (next > others.length) break;
      const row = others[d.gap];
      const edge =
        next === d.gap + 1 && accepts(row)
          ? top(d.gap) + size + row.offsetHeight * 0.6
          : (slot(d.gap) + slot(next) + height) / 2;
      if (centre <= edge) break;
      d.gap = next;
    }
    for (;;) {
      let next = d.gap - 1;
      while (next >= 0 && !allowed(next)) next--;
      if (next < 0) break;
      const row = others[next];
      const edge =
        next === d.gap - 1 && accepts(row)
          ? top(next) + row.offsetHeight * 0.4
          : (slot(d.gap) + slot(next) + height) / 2;
      if (centre >= edge) break;
      d.gap = next;
    }

    if (!tree) return;

    // Resting on a folder means "into it"; passing over it doesn't
    const below = others[d.gap];
    const above = others[d.gap - 1];
    const candidate =
      accepts(below) && centre > top(d.gap) + size
        ? below
        : accepts(above) && centre < top(d.gap - 1) + above.offsetHeight
          ? above
          : null;
    if (candidate !== (d.nestCandidate?.row ?? null)) {
      d.nestCandidate = candidate && { row: candidate, since: performance.now() };
    }
    const into =
      d.nestCandidate && performance.now() - d.nestCandidate.since > NEST_MS
        ? d.nestCandidate.row
        : null;
    if (into !== d.into) {
      d.into?.removeAttribute("data-drop-over");
      into?.setAttribute("data-drop-over", "true");
      d.into = into;
      d.overlay.toggleAttribute("data-over-target", Boolean(into));
    }

    if (hasChildren || !above || (above.dataset.depth === "0" && below?.dataset.depth !== "1")) {
      d.depth = 0;
    } else if (below?.dataset.depth === "1") {
      d.depth = 1;
    } else {
      // Below the last subfolder: slide sideways to choose in or out
      const dx = d.x - d.startX;
      d.depth = dx > 20 ? 1 : dx < -20 ? 0 : d.homeDepth;
    }
  }

  /** Positions of chips that wrap like text, in the given order. */
  function wrapped(order: HTMLElement[]): Map<HTMLElement, Point> {
    const style = getComputedStyle(container);
    const rowGap = parseFloat(style.rowGap) || 0;
    const columnGap = parseFloat(style.columnGap) || 0;
    const width = container.clientWidth;
    const places = new Map<HTMLElement, Point>();
    let x = 0;
    let y = 0;
    let lineHeight = 0;
    for (const el of order) {
      const box = el.getBoundingClientRect();
      if (x > 0 && x + box.width > width + 0.5) {
        x = 0;
        y += lineHeight + rowGap;
        lineHeight = 0;
      }
      places.set(el, { x, y });
      x += box.width + columnGap;
      lineHeight = Math.max(lineHeight, box.height);
    }
    return places;
  }

  const withItemAt = (d: Drag, others: HTMLElement[], index: number) => [
    ...others.slice(0, index),
    d.item,
    ...others.slice(index),
  ];

  function placeInWrap(d: Drag, others: HTMLElement[]) {
    const box = container.getBoundingClientRect();
    const x = d.rect.left + d.x - d.startX - box.left;
    const y = d.rect.top + d.y - d.startY - box.top;
    let best = Infinity;
    for (let i = 0; i <= others.length; i++) {
      const slot = wrapped(withItemAt(d, others, i)).get(d.item)!;
      const distance = Math.hypot(slot.x - x, slot.y - y);
      if (distance < best) {
        best = distance;
        d.gap = i;
      }
    }
  }

  function shiftRows(d: Drag, others: HTMLElement[], layout: DragListConfig["layout"]) {
    const set = (row: HTMLElement, x: number, y: number) => {
      const value = x || y ? `translate(${x}px, ${y}px)` : "";
      if (row.style.transform === value) return;
      row.style.transition = reducedMotion() ? "none" : SHIFT;
      row.style.transform = value;
    };
    if (layout === "wrap") {
      const places = wrapped(withItemAt(d, others, d.gap));
      const now = wrapped(withItemAt(d, others, d.home));
      for (const row of others) {
        set(row, places.get(row)!.x - now.get(row)!.x, places.get(row)!.y - now.get(row)!.y);
      }
      return;
    }
    const { size } = column(d, others);
    others.forEach((row, i) =>
      set(row, 0, (i >= d.gap ? size : 0) - (i >= d.home ? size : 0))
    );
  }

  // ---- While dragging -----------------------------------------------------

  function setTarget(d: Drag, element: HTMLElement | null) {
    if (element === (d.target?.element ?? null)) return;
    d.target?.element.removeAttribute("data-drop-over");
    element?.setAttribute("data-drop-over", "true");
    d.overlay.toggleAttribute("data-over-target", Boolean(element));
    d.target = element && { element, since: performance.now(), dwelt: false };
  }

  function autoScroll(d: Drag, seconds: number) {
    if (d.target?.element.dataset.dropTray !== undefined) return;
    const scroller =
      (d.touchId === null ? scrollParent(document.elementFromPoint(d.x, d.y)) : null) ??
      scrollParent(container);
    if (!scroller) return;
    const box = scroller.getBoundingClientRect();
    const tray = document.querySelector("[data-drop-tray]")?.getBoundingClientRect();
    const bottom = tray?.height ? Math.min(box.bottom, tray.top) : box.bottom;
    const past =
      d.y > bottom - EDGE && d.y - d.startY > TOUCH_SLOP
        ? d.y - (bottom - EDGE)
        : d.y < box.top + EDGE && d.startY - d.y > TOUCH_SLOP
          ? d.y - (box.top + EDGE)
          : 0;
    if (past) {
      const speed = Math.max(-1, Math.min(1, past / EDGE)) * MAX_SCROLL_SPEED;
      scroller.scrollTop += Math.sign(speed) * Math.max(1, Math.abs(speed) * seconds);
    }
  }

  function tick(now: number) {
    const d = drag;
    if (!d || settling) return;
    if (!d.item.isConnected) return cancel();
    d.frame = requestAnimationFrame(tick);
    const seconds = Math.min(0.05, (now - d.lastFrame) / 1000);
    d.lastFrame = now;

    if (Math.hypot(d.x - d.startX, d.y - d.startY) > TOUCH_SLOP) d.moved = true;
    d.overlay.style.transform = `translate(${d.x - d.startX}px, ${d.y - d.startY}px)`;
    autoScroll(d, seconds);
    update(d);
  }

  function update(d: Drag) {
    const config = getConfig();
    const others = rows().filter((row) => row !== d.item);
    d.home = Math.min(d.home, others.length);
    d.gap = Math.min(d.gap, others.length);

    const hit = config.dropsOnFolders
      ? document.elementFromPoint(d.x, d.y)?.closest<HTMLElement>(DROP_TARGETS)
      : null;
    setTarget(d, hit && (config.canDropOn?.(d.id, hit) ?? true) ? hit : null);
    if (d.target && !d.target.dwelt && performance.now() - d.target.since > DWELL_MS) {
      d.target.dwelt = true;
      d.target.element.dispatchEvent(new CustomEvent(DRAG_DWELL_EVENT, { bubbles: true }));
    }

    const box = container.getBoundingClientRect();
    const beside = d.touchId === null && (d.x < box.left - 24 || d.x > box.right + 24);
    if (d.target || (config.dropsOnFolders && beside)) {
      d.gap = d.home;
    } else if (config.layout === "wrap") {
      placeInWrap(d, others);
    } else {
      placeInColumn(d, others, config.layout === "tree");
    }
    shiftRows(d, others, config.layout);
  }

  // ---- Picking up and letting go ------------------------------------------

  function begin() {
    if (!press || settling) return;
    const p = press;
    press = null;
    window.clearTimeout(p.timer);
    const config = getConfig();
    if (!p.item.isConnected) return;
    config.onStart?.(p.id, p.touchId !== null);

    const rect = p.item.getBoundingClientRect();
    const overlay = document.createElement("div");
    overlay.className = "drag-overlay";
    overlay.dataset.layout = config.layout;
    overlay.setAttribute("aria-hidden", "true");
    Object.assign(overlay.style, {
      left: `${rect.left}px`,
      top: `${rect.top}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
    });
    const copy = p.item.cloneNode(true) as HTMLElement;
    for (const el of [copy, ...copy.querySelectorAll<HTMLElement>("*")]) {
      delete el.dataset.sortId;
      delete el.dataset.dropFolder;
      el.removeAttribute("id");
    }
    copy.classList.add("drag-overlay-card");
    // Shrink towards the finger when held over a folder
    copy.style.transformOrigin = `${p.startX - rect.left}px ${p.startY - rect.top}px`;
    overlay.append(copy);
    document.body.append(overlay);

    const home = rows().indexOf(p.item);
    const depth = p.item.dataset.depth === "1" ? 1 : 0;
    drag = {
      ...p,
      overlay,
      rect,
      home,
      homeDepth: depth,
      gap: home,
      depth,
      moved: false,
      into: null,
      nestCandidate: null,
      target: null,
      lastFrame: performance.now(),
      frame: requestAnimationFrame(tick),
    };
    p.item.style.visibility = "hidden";
    container.dataset.dragging = "true";
    document.documentElement.dataset.dragging = "true";
    window.getSelection()?.removeAllRanges();
    if (p.touchId !== null) navigator.vibrate?.(10);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("blur", cancel);
  }

  /** Put the page back to how React left it, sliding any row that jumped. */
  function finish(d: Drag, before: Map<HTMLElement, DOMRect>) {
    d.overlay.remove();
    d.item.style.visibility = "";
    d.into?.removeAttribute("data-drop-over");
    d.target?.element.removeAttribute("data-drop-over");
    for (const row of before.keys()) {
      row.style.transition = "none";
      row.style.transform = "";
    }
    for (const [row, was] of before) {
      const now = row.getBoundingClientRect();
      row.style.transition = "";
      const dx = was.left - now.left;
      const dy = was.top - now.top;
      if (row !== d.item && now.height && Math.hypot(dx, dy) > 1.5 && !reducedMotion()) {
        row.animate(
          [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }],
          { duration: 220, easing: EASE }
        );
      }
    }
  }

  function measure(): Map<HTMLElement, DOMRect> {
    return new Map(rows().map((row) => [row, row.getBoundingClientRect()]));
  }

  function release(d: Drag) {
    cancelAnimationFrame(d.frame);
    window.removeEventListener("keydown", onKeyDown, true);
    window.removeEventListener("blur", cancel);
    delete document.documentElement.dataset.dragging;
  }

  function done() {
    drag = null;
    settling = false;
    delete container.dataset.dragging;
    getConfig().onEnd?.();
  }

  async function glide(d: Drag, to: Point, shrink: boolean) {
    d.overlay.dataset.settling = "true";
    await d.overlay
      .animate(
        [
          { transform: d.overlay.style.transform || "none", opacity: 1 },
          {
            transform: `translate(${to.x}px, ${to.y}px)`,
            opacity: shrink ? 0 : 1,
          },
        ],
        { duration: reducedMotion() ? 1 : 200, easing: EASE, fill: "forwards" }
      )
      .finished.catch(() => undefined);
  }

  /** Where the gap is, as a distance from where the row was picked up. */
  function slotOffset(d: Drag, layout: DragListConfig["layout"]): Point {
    const others = rows().filter((row) => row !== d.item);
    const box = container.getBoundingClientRect();
    if (layout === "wrap") {
      const slot = wrapped(withItemAt(d, others, d.gap)).get(d.item)!;
      return { x: box.left + slot.x - d.rect.left, y: box.top + slot.y - d.rect.top };
    }
    return {
      x: (d.depth - d.homeDepth) * INDENT,
      y: box.top + column(d, others).slot(d.gap) - d.rect.top,
    };
  }

  async function drop() {
    const d = drag;
    if (!d || settling) return;
    // The last move may not have been drawn yet
    if (Math.hypot(d.x - d.startX, d.y - d.startY) > TOUCH_SLOP) d.moved = true;
    if (!d.item.isConnected) return cancel();
    d.overlay.style.transform = `translate(${d.x - d.startX}px, ${d.y - d.startY}px)`;
    update(d);
    settling = true;
    release(d);
    const config = getConfig();

    const onto = d.target?.element ?? d.into;
    if (onto) {
      const box = onto.getBoundingClientRect();
      await glide(
        d,
        {
          x: d.x - d.startX,
          y: box.top + box.height / 2 - d.startY,
        },
        true
      );
      if (drag !== d) return;
      if (d.into) {
        const before = measure();
        config.onReorder(d.id, { into: d.into.dataset.sortId! });
        finish(d, before);
      } else {
        const change = nextChange(container, 250);
        config.onDropOn?.(d.id, onto);
        const before = measure();
        await change;
        if (drag !== d) return;
        finish(d, before);
      }
      return done();
    }

    await glide(d, slotOffset(d, config.layout), false);
    if (drag !== d) return;
    const before = measure();
    if (d.gap !== d.home || d.depth !== d.homeDepth) {
      config.onReorder(d.id, { index: d.gap, depth: d.depth });
    }
    finish(d, before);
    done();
    if (!d.moved && d.touchId !== null) config.onHold?.(d.id, { clientX: d.x, clientY: d.y });
  }

  function cancel() {
    if (press) window.clearTimeout(press.timer);
    press = null;
    const d = drag;
    if (!d) return;
    release(d);
    finish(d, measure());
    done();
  }

  // ---- Input --------------------------------------------------------------

  function startPress(event: Event, x: number, y: number, touchId: number | null) {
    const from = event.target as Element;
    if (press) window.clearTimeout(press.timer);
    press = null;
    if (drag || settling || from.closest("[data-no-drag], input, textarea")) return;
    const item = from.closest<HTMLElement>("[data-sort-id]");
    if (!item || item.parentElement !== container) return;
    if (getConfig().canStart?.(item) === false) return;
    press = {
      item,
      id: item.dataset.sortId!,
      touchId,
      startX: x,
      startY: y,
      x,
      y,
      timer: touchId === null ? 0 : window.setTimeout(begin, HOLD_MS),
    };
  }

  function onTouchStart(event: TouchEvent) {
    if (drag) return;
    if (event.touches.length > 1) return cancel();
    const touch = event.changedTouches[0];
    startPress(event, touch.clientX, touch.clientY, touch.identifier);
  }

  function onTouchMove(event: TouchEvent) {
    const active = drag ?? press;
    if (!active) return;
    // Stops the page scrolling and the swipe inside the row
    if (drag) {
      if (event.cancelable) event.preventDefault();
      event.stopPropagation();
    }
    const touch = [...event.changedTouches].find((t) => t.identifier === active.touchId);
    if (!touch) return;
    active.x = touch.clientX;
    active.y = touch.clientY;
    if (
      !drag &&
      Math.hypot(active.x - active.startX, active.y - active.startY) > TOUCH_SLOP
    ) {
      cancel();
    }
  }

  function onTouchEnd(event: TouchEvent) {
    if (!drag) return cancel();
    if (![...event.changedTouches].some((t) => t.identifier === drag!.touchId)) return;
    if (event.cancelable) event.preventDefault(); // No tap on the row
    void drop();
  }

  function onTouchCancel() {
    if (!settling) cancel();
  }

  function onContextMenu(event: Event) {
    // Touch screens send this on a long press, which is ours
    if ((press ?? drag)?.touchId != null) {
      event.preventDefault();
      event.stopPropagation();
    } else {
      cancel();
    }
  }

  function onMouseDown(event: MouseEvent) {
    if (event.button !== 0 || event.ctrlKey) return;
    startPress(event, event.clientX, event.clientY, null);
    if (!press) return;
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp, true);
  }

  function onMouseMove(event: MouseEvent) {
    const active = drag ?? press;
    if (!active || settling) return;
    active.x = event.clientX;
    active.y = event.clientY;
    if (drag) {
      event.preventDefault();
    } else if (
      Math.hypot(active.x - active.startX, active.y - active.startY) > MOUSE_SLOP
    ) {
      begin();
    }
  }

  function onMouseUp() {
    stopMouse();
    press = null;
    if (!drag || settling) return;
    // Letting go over a link must not open it
    const swallow = (event: Event) => {
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener("click", swallow, { capture: true, once: true });
    window.setTimeout(() => window.removeEventListener("click", swallow, true), 0);
    void drop();
  }

  function stopMouse() {
    window.removeEventListener("mousemove", onMouseMove);
    window.removeEventListener("mouseup", onMouseUp, true);
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key !== "Escape" || settling) return;
    event.preventDefault();
    event.stopPropagation();
    cancel();
  }

  const preventNativeDrag = (event: Event) => event.preventDefault();

  // Safari only lets a touch be taken over by a listener that was there first
  const early = { capture: true, passive: false };
  container.addEventListener("touchstart", onTouchStart, { passive: true });
  container.addEventListener("touchmove", onTouchMove, early);
  container.addEventListener("touchend", onTouchEnd, early);
  container.addEventListener("touchcancel", onTouchCancel);
  container.addEventListener("contextmenu", onContextMenu);
  container.addEventListener("mousedown", onMouseDown);
  container.addEventListener("dragstart", preventNativeDrag);

  return () => {
    settling = false;
    cancel();
    stopMouse();
    container.removeEventListener("touchstart", onTouchStart);
    container.removeEventListener("touchmove", onTouchMove, early);
    container.removeEventListener("touchend", onTouchEnd, early);
    container.removeEventListener("touchcancel", onTouchCancel);
    container.removeEventListener("contextmenu", onContextMenu);
    container.removeEventListener("mousedown", onMouseDown);
    container.removeEventListener("dragstart", preventNativeDrag);
  };
}
