"use client";

import { create } from "zustand";
import type { NoteId } from "@/types";

type NoteDragState = {
  /** A note is being dragged by touch, so the move bar shows. */
  touchDragging: boolean;
  /** The note whose new folder is being chosen. */
  movingNoteId: NoteId | null;
  set: (state: Partial<Pick<NoteDragState, "touchDragging" | "movingNoteId">>) => void;
};

export const useNoteDragStore = create<NoteDragState>((set) => ({
  touchDragging: false,
  movingNoteId: null,
  set,
}));
