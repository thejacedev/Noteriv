"use client";

import { useTranslation } from "@/lib/use-translation";

import { useCallback, useEffect, useRef, useState } from "react";

export interface ConfirmOptions {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  // Destructive actions get a red confirm button.
  danger?: boolean;
}

export interface ChoiceOptions extends ConfirmOptions {
  /**
   * A third button, after the confirm button, such as Save in "Save before
   * closing?". It is the button that has focus when the dialog opens.
   */
  extraLabel: string;
}

/** Which button was picked. Escape and a click beside the dialog are "cancel". */
export type DialogChoice = "confirm" | "extra" | "cancel";

interface PendingConfirm extends ConfirmOptions {
  extraLabel?: string;
  resolve: (choice: DialogChoice) => void;
}

let enqueue: ((request: PendingConfirm) => void) | null = null;

function dialogText(options: ConfirmOptions): string {
  return options.message ? `${options.title}\n\n${options.message}` : options.title;
}

/**
 * Ask the user to confirm an action. Resolves true only if they pick the
 * confirm button. Falls back to the native prompt when no host is mounted.
 */
export function confirmDialog(options: ConfirmOptions): Promise<boolean> {
  const push = enqueue;
  if (!push) return Promise.resolve(window.confirm(dialogText(options)));
  return new Promise((resolve) => push({ ...options, resolve: (choice) => resolve(choice === "confirm") }));
}

/**
 * Ask with three buttons: cancel, confirm and an extra one. Without a host
 * the native prompt can only offer two, so its OK means the extra button
 * (the safe one, such as Save) and the confirm button is not offered.
 * Tauri's dialog plugin makes window.confirm return a promise, so its
 * answer is awaited, never tested as it comes back.
 */
export function choiceDialog(options: ChoiceOptions): Promise<DialogChoice> {
  const push = enqueue;
  if (!push) {
    return Promise.resolve(window.confirm(dialogText(options))).then((ok): DialogChoice => (ok ? "extra" : "cancel"));
  }
  return new Promise((resolve) => push({ ...options, resolve }));
}

export default function ConfirmDialogHost() {
  const t = useTranslation();
  const [queue, setQueue] = useState<PendingConfirm[]>([]);
  const current = queue[0] ?? null;
  const currentRef = useRef<PendingConfirm | null>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const extraRef = useRef<HTMLButtonElement>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    enqueue = (request) => setQueue((q) => [...q, request]);
    return () => {
      enqueue = null;
    };
  }, []);

  const settle = useCallback((choice: DialogChoice) => {
    const request = currentRef.current;
    if (!request) return;
    currentRef.current = null;
    request.resolve(choice);
    setQueue((q) => (q[0] === request ? q.slice(1) : q));
  }, []);

  useEffect(() => {
    currentRef.current = current;
    if (!current) {
      restoreFocusRef.current?.focus();
      restoreFocusRef.current = null;
      return;
    }
    if (!restoreFocusRef.current && document.activeElement instanceof HTMLElement) {
      restoreFocusRef.current = document.activeElement;
    }
    // Keep Enter from confirming a destructive action by accident.
    (current.extraLabel ? extraRef : current.danger ? cancelRef : confirmRef).current?.focus();
  }, [current]);

  // Registered once at mount so it runs before the capture listeners that
  // modals add later, keeping Escape and app hotkeys away from them.
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (!currentRef.current) return;
      e.stopImmediatePropagation();
      if (e.key === "Escape") {
        e.preventDefault();
        settle("cancel");
      } else if (e.key === "Tab") {
        // Keep focus on the dialog's buttons, in their order on screen.
        e.preventDefault();
        const buttons = [cancelRef.current, confirmRef.current, extraRef.current]
          .filter((b): b is HTMLButtonElement => b !== null);
        if (buttons.length === 0) return;
        const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
        const step = e.shiftKey ? -1 : 1;
        const next = at === -1 ? (e.shiftKey ? buttons.length - 1 : 0) : (at + step + buttons.length) % buttons.length;
        buttons[next].focus();
      }
    };
    window.addEventListener("keydown", handleKey, true);
    return () => window.removeEventListener("keydown", handleKey, true);
  }, [settle]);

  if (!current) return null;

  return (
    <div className="confirm-overlay" onClick={(e) => { if (e.target === e.currentTarget) settle("cancel"); }}>
      <div
        className="confirm-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        aria-describedby={current.message ? "confirm-dialog-message" : undefined}
      >
        <h2 id="confirm-dialog-title" className="confirm-title">{current.title}</h2>
        {current.message && (
          <p id="confirm-dialog-message" className="confirm-message">{current.message}</p>
        )}
        <div className="confirm-actions">
          <button ref={cancelRef} className="confirm-btn" onClick={() => settle("cancel")}>
            {current.cancelLabel ?? t("Cancel")}
          </button>
          <button
            ref={confirmRef}
            className={`confirm-btn ${
              current.extraLabel
                ? current.danger ? "confirm-btn-danger-quiet" : ""
                : current.danger ? "confirm-btn-danger" : "confirm-btn-primary"
            }`}
            onClick={() => settle("confirm")}
          >
            {current.confirmLabel ?? t("Confirm")}
          </button>
          {current.extraLabel && (
            <button ref={extraRef} className="confirm-btn confirm-btn-primary" onClick={() => settle("extra")}>
              {current.extraLabel}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
