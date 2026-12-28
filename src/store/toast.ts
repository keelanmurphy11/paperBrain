"use client";

import { create } from "zustand";

export type ToastVariant = "error" | "success" | "info";

export type ToastAction = { label: string; run: () => void };

export type Toast = {
  id: string;
  message: string;
  variant: ToastVariant;
  action?: ToastAction;
};

type ToastOptions = {
  /** Replaces an earlier message with the same key. */
  key?: string;
  action?: ToastAction;
};

type ToastState = {
  toasts: Toast[];
  push: (
    message: string,
    variant?: ToastVariant,
    options?: ToastOptions
  ) => void;
  dismiss: (id: string) => void;
};

let toastSeq = 0;

export const useToastStore = create<ToastState>((set) => ({
  toasts: [],

  push: (message, variant = "info", { key, action } = {}) => {
    const id = `${key ?? "toast"}-${++toastSeq}`;
    set((state) => ({
      toasts: [
        ...state.toasts
          .filter((t) => !key || !t.id.startsWith(`${key}-`))
          .slice(-4),
        { id, message, variant, action },
      ],
    }));
    if (typeof window !== "undefined") {
      window.setTimeout(() => {
        set((state) => ({
          toasts: state.toasts.filter((t) => t.id !== id),
        }));
      }, action ? 7000 : 4200);
    }
  },

  dismiss: (id) =>
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    })),
}));

export function toast(
  message: string,
  variant: ToastVariant = "info",
  options?: ToastOptions
): void {
  useToastStore.getState().push(message, variant, options);
}
