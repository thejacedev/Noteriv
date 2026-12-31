"use client";

import { useEffect, useRef, useState } from "react";
import type { EditorView } from "@codemirror/view";
import { formatFileSize } from "@/lib/attachment-utils";
import { useDialogKeys } from "@/lib/dialog-keys";
import { IMAGE_EXTENSIONS } from "@/lib/image-insert";
import { addressFor, imageChange, type ImagePlace } from "@/lib/image-text";
import { attachmentFolderName } from "@/lib/vault-prefs";
import { vaultRelative } from "@/lib/vault-links";
import { liveMarkdownPlugin } from "./markdown/plugin";
import { vaultImagePath } from "./markdown/renderers/images";
import "../styles/link-dialog.css";

interface ImageDialogProps {
  view: EditorView;
  place: ImagePlace;
  vaultPath?: string;
  /** `message` says why the image was not added after all. */
  onClose: (message?: string) => void;
}

/** Whether images are stored in the note is remembered: who wants it once wants it again. */
const EMBED_KEY = "noteriv-embed-images";

function storedEmbed(): boolean {
  try {
    return localStorage.getItem(EMBED_KEY) === "1";
  } catch {
    return false;
  }
}

/** Asks for an image, as an address or a file, and puts it in the note (issue 169). */
export default function ImageDialog({ view, place, vaultPath, onClose }: ImageDialogProps) {
  const [alt, setAlt] = useState(place.alt);
  const [address, setAddress] = useState(place.address);
  const [file, setFile] = useState<{ path: string; size: number } | null>(null);
  const [embed, setEmbed] = useState(storedEmbed);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLFormElement>(null);
  const altRef = useRef<HTMLInputElement>(null);
  const addressRef = useRef<HTMLInputElement>(null);
  const open = useRef(true);
  // Once the path of a picked file is changed by hand, it is something typed.
  const picked = file !== null && file.path === address ? file : null;
  const ready = address.trim() !== "" && !adding;

  useEffect(() => {
    (place.alt ? addressRef : altRef).current?.focus();
    open.current = true;
    return () => { open.current = false; };
  }, [place]);

  const select = async () => {
    const chosen = await window.electronAPI?.showOpenDialog({
      title: "Select an image",
      properties: ["openFile"],
      filters: [{ name: "Images", extensions: IMAGE_EXTENSIONS }],
    });
    const path = chosen && !chosen.canceled ? chosen.filePaths[0] : undefined;
    if (!path || !open.current) return;
    const size = (await window.electronAPI.readBinaryChunk?.(path, 0, 0))?.size ?? 0;
    setFile({ path, size });
    setAddress(path);
    setError(null);
    altRef.current?.focus();
  };

  const toggleEmbed = () => {
    setEmbed(!embed);
    setError(null);
    try {
      localStorage.setItem(EMBED_KEY, embed ? "0" : "1");
    } catch {
      // Not remembered, then.
    }
  };

  const submit = async () => {
    if (adding) return;
    if (!ready) {
      addressRef.current?.focus();
      return;
    }
    setAdding(true);
    setError(null);
    const notePath = place.notePath || undefined;
    const result = await addressFor({ address, picked: picked !== null, embed }, window.electronAPI, vaultPath, notePath, (path) =>
      vaultPath || notePath ? vaultImagePath(vaultPath || "", notePath, path) : null
    ).catch(() => ({ error: "The image could not be added." }));
    // Left with Cancel while the image was on its way.
    if (!open.current) return;
    if ("error" in result) {
      setAdding(false);
      setError(result.error);
      return;
    }
    const live = view.plugin(liveMarkdownPlugin) !== null;
    const change = view.dom.isConnected ? imageChange(view.state, place, alt, result.address, live) : null;
    if (change) view.dispatch(change);
    onClose(change ? undefined : "The note changed in the meantime, so the image was not added.");
  };
  useDialogKeys(dialogRef, () => { void submit(); }, () => onClose());

  let hint = "";
  if (embed) {
    if (picked) hint = `Makes the note ${formatFileSize(Math.ceil(picked.size / 3) * 4)} larger.`;
    else if (/^\s*https?:/i.test(address)) hint = "The image is downloaded once and then is part of the note.";
    else hint = "The image is part of the note, without a file or link of its own.";
  } else if (picked && vaultPath && vaultRelative(vaultPath, picked.path) === null) {
    hint = `The file is copied to “${attachmentFolderName()}” in the vault.`;
  }

  return (
    // On the press: letting go of a selection out here must not close it.
    <div className="confirm-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <form
        ref={dialogRef}
        className="confirm-dialog ld-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="image-dialog-title"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <h2 id="image-dialog-title" className="confirm-title">Add an image</h2>
        <div className="ld-fields">
          <label htmlFor="image-dialog-alt">Alt text</label>
          <input
            id="image-dialog-alt"
            ref={altRef}
            type="text"
            value={alt}
            placeholder="Describe what the image shows"
            autoComplete="off"
            onChange={(e) => setAlt(e.target.value)}
          />
          <label htmlFor="image-dialog-address">Link</label>
          <div className="ld-with-button">
            <input
              id="image-dialog-address"
              ref={addressRef}
              type="text"
              value={address}
              placeholder="https://example.com/image.jpg"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              onChange={(e) => {
                setAddress(e.target.value);
                setError(null);
              }}
            />
            <button type="button" className="confirm-btn" onClick={() => { void select(); }}>Select</button>
          </div>
        </div>
        <div className="ld-switch">
          <span id="image-dialog-embed">Store the image in the note (Base64)</span>
          <button
            type="button"
            className={`st-toggle${embed ? " st-toggle-on" : ""}`}
            role="switch"
            aria-checked={embed}
            aria-labelledby="image-dialog-embed"
            onClick={toggleEmbed}
          >
            <span className="st-toggle-thumb" />
          </button>
        </div>
        <p className={`ld-hint${error ? " ld-error" : ""}`} role={error ? "alert" : undefined}>{error ?? hint}</p>
        <div className="confirm-actions ld-actions">
          <button type="button" className="confirm-btn" onClick={() => onClose()}>Cancel</button>
          <button type="submit" className="confirm-btn confirm-btn-primary ld-submit" disabled={!ready}>
            {adding ? "Adding…" : "Add image"}
          </button>
        </div>
      </form>
    </div>
  );
}
