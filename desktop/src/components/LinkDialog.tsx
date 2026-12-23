"use client";

import { useEffect, useRef, useState } from "react";
import type { LinkDraft } from "@/lib/link-text";
import "../styles/link-dialog.css";

interface LinkDialogProps {
  draft: LinkDraft;
  onSubmit: (text: string, address: string) => void;
  onCancel: () => void;
}

/** Asks for a link's text and its address (issue 133). Enter adds the link from either field. */
export default function LinkDialog({ draft, onSubmit, onCancel }: LinkDialogProps) {
  const [text, setText] = useState(draft.text);
  const [address, setAddress] = useState(draft.address);
  const dialogRef = useRef<HTMLFormElement>(null);
  const textRef = useRef<HTMLInputElement>(null);
  const addressRef = useRef<HTMLInputElement>(null);
  const ready = address.trim() !== "";

  // The first field that is still to be filled in; of a link that is there, the address.
  useEffect(() => {
    const field = draft.text ? addressRef.current : textRef.current;
    field?.focus();
    field?.select();
  }, [draft]);

  const actions = useRef({ submit: () => {}, cancel: () => {} });
  useEffect(() => {
    actions.current = {
      submit: () => {
        if (ready) onSubmit(text, address);
        else addressRef.current?.focus();
      },
      cancel: onCancel,
    };
  });

  // Ahead of everything else that listens for keys, so that no shortcut of
  // the app runs behind the dialog.
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      e.stopImmediatePropagation();
      // An input method uses these keys itself while a word is being put together.
      if (e.isComposing) return;
      if (e.key === "Escape") {
        e.preventDefault();
        actions.current.cancel();
      } else if (e.key === "Enter" && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        actions.current.submit();
      } else if (e.key === "Tab") {
        e.preventDefault();
        const stops = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>("input, button:not(:disabled)") ?? []);
        if (stops.length === 0) return;
        const at = stops.indexOf(document.activeElement as HTMLElement);
        stops[(at + (e.shiftKey ? -1 : 1) + stops.length) % stops.length].focus();
      }
    };
    window.addEventListener("keydown", handleKey, true);
    return () => window.removeEventListener("keydown", handleKey, true);
  }, []);

  return (
    // On the press: letting go of a selection out here must not close it.
    <div className="confirm-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel(); }}>
      <form
        ref={dialogRef}
        className="confirm-dialog ld-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="link-dialog-title"
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) onSubmit(text, address);
        }}
      >
        <h2 id="link-dialog-title" className="confirm-title">{draft.existing ? "Change link" : "Add a link"}</h2>
        <div className="ld-fields">
          <label htmlFor="link-dialog-text">Text</label>
          <input
            id="link-dialog-text"
            ref={textRef}
            type="text"
            value={text}
            placeholder="The words to show"
            autoComplete="off"
            onChange={(e) => setText(e.target.value)}
          />
          <label htmlFor="link-dialog-address">Link</label>
          <input
            id="link-dialog-address"
            ref={addressRef}
            type="text"
            value={address}
            placeholder="https://example.com"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            onChange={(e) => setAddress(e.target.value)}
          />
        </div>
        <div className="confirm-actions">
          <button type="button" className="confirm-btn" onClick={onCancel}>Cancel</button>
          <button type="submit" className="confirm-btn confirm-btn-primary ld-submit" disabled={!ready}>
            {draft.existing ? "Change" : "Add link"}
          </button>
        </div>
      </form>
    </div>
  );
}
