"use client";

import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { cn } from "@/lib/utils";

const FADE = { duration: 180, easing: "cubic-bezier(0.22, 1, 0.36, 1)" };

type MobilePageTransitionProps = {
  children: ReactNode;
  className?: string;
  /** Extra key segment for same-path pane switches (e.g. mobile All Notes). */
  forceKey?: string;
};

/**
 * Fades a newly opened page in on mobile, without moving it or remounting it.
 * Going back shows the page at once: iOS already animates its swipe back.
 */
export function MobilePageTransition({
  children,
  className,
  forceKey,
}: MobilePageTransitionProps) {
  const pathname = usePathname();
  const routeKey = forceKey ? `${pathname}:${forceKey}` : pathname;
  const pageRef = useRef<HTMLDivElement>(null);
  const prevKeyRef = useRef(routeKey);
  const goingBackRef = useRef(false);

  useEffect(() => {
    const onPopState = () => {
      goingBackRef.current = true;
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  // Before paint, or the page would show once in full and then start to fade
  useLayoutEffect(() => {
    if (routeKey === prevKeyRef.current) return;
    prevKeyRef.current = routeKey;
    const goingBack = goingBackRef.current;
    goingBackRef.current = false;
    if (
      goingBack ||
      !window.matchMedia(
        "(max-width: 767px) and (prefers-reduced-motion: no-preference)"
      ).matches
    ) {
      return;
    }
    const fade = pageRef.current?.animate(
      [{ opacity: 0 }, { opacity: 1 }],
      FADE
    );
    return () => fade?.cancel();
  }, [routeKey]);

  return (
    <div ref={pageRef} className={cn("h-full w-full", className)}>
      {children}
    </div>
  );
}
