"use client";

import { useCallback, useLayoutEffect, useRef } from "react";
import { attachDragList, type DragListConfig } from "@/lib/drag/drag-list";

/** Ref for a list whose rows can be dragged. See lib/drag/drag-list.ts. */
export function useDragList(config: DragListConfig) {
  const latest = useRef(config);
  useLayoutEffect(() => {
    latest.current = config;
  });
  return useCallback(
    (container: HTMLElement | null) =>
      container ? attachDragList(container, () => latest.current) : undefined,
    []
  );
}
