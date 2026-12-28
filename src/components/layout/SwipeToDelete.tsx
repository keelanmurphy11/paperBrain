"use client";

import { Trash2 } from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";

/** Width of the Delete button when a row rests open. */
const BUTTON_WIDTH = 88;
/** Movement before we decide between a swipe, a scroll and a tap. */
const SLOP = 8;
/** A finger held still for this long is dragging the row, not swiping it. */
const HOLD_TIME = 250;
/** Letting go beyond this share of the row deletes without a second tap. */
const FULL_SWIPE = 0.55;
/** Pixels per millisecond that count as a flick. */
const FLICK = 0.4;
const SETTLE = "280ms cubic-bezier(0.32, 0.72, 0, 1)";
const REMOVE_TIME = 260;

type Swipe = {
  pointerId: number;
  startX: number;
  startY: number;
  startedAt: number;
  /** Where the row was when the finger came down. */
  from: number;
  phase: "deciding" | "swiping" | "ignored";
  moved: boolean;
  lastX: number;
  lastAt: number;
  velocity: number;
};

type SwipeToDeleteProps = {
  /** Read out for the Delete button. */
  label: string;
  onDelete: () => void;
  children: ReactNode;
};

/**
 * Swipe a row left to uncover Delete, or all the way to delete at once.
 * Touch only. Moves the elements directly, so the row keeps up with the finger.
 */
export function SwipeToDelete({ label, onDelete, children }: SwipeToDeleteProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const swipeRef = useRef<Swipe | null>(null);
  const offsetRef = useRef(0);
  const removingRef = useRef(false);
  /** The touch that just ended was a swipe, so its click is not a tap. */
  const swallowClickRef = useRef(false);
  const [open, setOpen] = useState(false);

  const moveTo = useCallback((offset: number, animate: boolean) => {
    const row = rowRef.current;
    const button = buttonRef.current;
    if (!row || !button) return;
    offsetRef.current = offset;
    const transition = animate ? SETTLE : "";
    row.style.transition = transition && `transform ${transition}`;
    row.style.transform = offset ? `translate3d(${offset}px, 0, 0)` : "";
    button.style.transition = transition && `width ${transition}`;
    button.style.width = `${-offset}px`;
    const full = -offset > row.offsetWidth * FULL_SWIPE;
    button.dataset.full = String(full);
  }, []);

  const settle = useCallback(
    (toOpen: boolean) => {
      moveTo(toOpen ? -BUTTON_WIDTH : 0, true);
      setOpen(toOpen);
    },
    [moveTo]
  );

  // Touching anything else closes an open row, as in other iPhone lists
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) settle(false);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [open, settle]);

  function remove() {
    const root = rootRef.current;
    const row = rowRef.current;
    if (removingRef.current || !root || !row) return;
    removingRef.current = true;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      onDelete();
      return;
    }
    moveTo(-row.offsetWidth, true);
    root.style.overflow = "hidden";
    root.animate([{ height: `${root.offsetHeight}px` }, { height: "0px" }], {
      duration: REMOVE_TIME - 60,
      delay: 60,
      easing: "ease-out",
      fill: "forwards",
    });
    // Not tied to the animation, which ends early if the list goes away
    window.setTimeout(onDelete, REMOVE_TIME);
  }

  function handlePointerDown(event: ReactPointerEvent) {
    swallowClickRef.current = false;
    if (event.pointerType !== "touch" || removingRef.current) return;
    if (!event.isPrimary) return;
    swipeRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startedAt: event.timeStamp,
      from: offsetRef.current,
      phase: "deciding",
      moved: false,
      lastX: event.clientX,
      lastAt: event.timeStamp,
      velocity: 0,
    };
  }

  function handlePointerMove(event: ReactPointerEvent) {
    const swipe = swipeRef.current;
    if (!swipe || swipe.pointerId !== event.pointerId) return;
    if (swipe.phase === "ignored") return;
    const dx = event.clientX - swipe.startX;
    const dy = event.clientY - swipe.startY;

    if (swipe.phase === "deciding") {
      const distance = Math.max(Math.abs(dx), Math.abs(dy));
      if (!swipe.moved && distance > 2) {
        swipe.moved = true;
        if (event.timeStamp - swipe.startedAt > HOLD_TIME) {
          swipe.phase = "ignored";
          return;
        }
      }
      if (distance < SLOP) return;
      const sideways = Math.abs(dx) > Math.abs(dy);
      // A closed row only moves left; to the right is the iPhone's Back swipe
      const useful = dx < 0 || swipe.from < 0;
      const dragging = rootRef.current?.closest('[data-dragging="true"]');
      if (!sideways || !useful || dragging) {
        swipe.phase = "ignored";
        return;
      }
      swipe.phase = "swiping";
      // Start from here, so the row doesn't jump by the distance so far
      swipe.startX = event.clientX;
      swipe.lastX = event.clientX;
      swipe.lastAt = event.timeStamp;
      swallowClickRef.current = true;
      rootRef.current?.setPointerCapture(event.pointerId);
      return;
    }

    const elapsed = event.timeStamp - swipe.lastAt;
    if (elapsed > 0) {
      swipe.velocity = (event.clientX - swipe.lastX) / elapsed;
      swipe.lastX = event.clientX;
      swipe.lastAt = event.timeStamp;
    }
    moveTo(Math.min(0, swipe.from + dx), false);
  }

  function handlePointerUp(event: ReactPointerEvent) {
    const swipe = swipeRef.current;
    if (!swipe || swipe.pointerId !== event.pointerId) return;
    swipeRef.current = null;
    if (swipe.phase !== "swiping") return;
    const row = rowRef.current;
    if (row && -offsetRef.current > row.offsetWidth * FULL_SWIPE) {
      remove();
      return;
    }
    // A finger that stopped before letting go isn't flicking
    const velocity = event.timeStamp - swipe.lastAt < 80 ? swipe.velocity : 0;
    if (Math.abs(velocity) > FLICK) settle(velocity < 0);
    else settle(-offsetRef.current > BUTTON_WIDTH / 2);
  }

  /** The browser took over, usually to scroll. */
  function handlePointerCancel(event: ReactPointerEvent) {
    const swipe = swipeRef.current;
    if (!swipe || swipe.pointerId !== event.pointerId) return;
    swipeRef.current = null;
    if (swipe.phase === "swiping") settle(swipe.from < 0);
  }

  /** Neither a swipe nor a tap on an open row should open the note. */
  function handleRowClick(event: ReactMouseEvent) {
    if (!swallowClickRef.current && offsetRef.current === 0) return;
    event.stopPropagation();
    event.preventDefault();
    if (!swallowClickRef.current) settle(false);
    swallowClickRef.current = false;
  }

  return (
    <div
      ref={rootRef}
      className="relative [touch-action:pan-y_pinch-zoom]"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
    >
      <div ref={rowRef} onClickCapture={handleRowClick}>
        {children}
      </div>
      <button
        ref={buttonRef}
        type="button"
        aria-label={label}
        aria-hidden={!open}
        tabIndex={open ? 0 : -1}
        onClick={remove}
        style={{ width: 0 }}
        className="ui-swipe-delete group/delete absolute inset-y-0 right-0 overflow-hidden bg-[#c23a2e] text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/60"
      >
        {/* Sits at the button's right edge, and jumps left once letting go deletes */}
        <span
          style={{ width: BUTTON_WIDTH }}
          className="absolute inset-y-0 right-0 flex flex-col items-center justify-center gap-1 text-[13px] font-medium transition-[right] duration-200 ease-out group-data-[full=true]/delete:right-[calc(100%-88px)]"
        >
          <Trash2 className="size-5" strokeWidth={1.75} aria-hidden />
          Delete
        </span>
      </button>
    </div>
  );
}
