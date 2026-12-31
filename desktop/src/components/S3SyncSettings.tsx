"use client";

import { useEffect, useState } from "react";
import type { S3SyncConfig } from "@/lib/sync-providers";
import "../styles/ai-chat.css";

const KEY_TEXT: Record<StoredKeyState, string> = {
  saved: "Saved in your system's password store, and not in the settings file.",
  session: "Kept until you close Noteriv: this system has no password store it could use.",
  none: "The service shows it once, when the access key is made.",
  locked: "Your system's password store does not answer. Unlock it if it is locked, or paste the key.",
};

function Row({ label, desc, children }: { label: string; desc: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="st-row">
      <div className="st-row-info">
        <span className="st-row-label">{label}</span>
        <span className="st-row-desc">{desc}</span>
      </div>
      <div className="st-row-control">{children}</div>
    </div>
  );
}

/** The secret access key. The page can save it and forget it, and never read it. */
function SecretKey({ vaultId, onChange }: { vaultId: string; onChange: () => void }) {
  const [keyState, setKeyState] = useState<StoredKeyState | null>(null);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let current = true;
    window.electronAPI?.s3KeyState?.(vaultId).then(
      (state) => { if (current) setKeyState(state); },
      () => { if (current) setKeyState("locked"); },
    );
    return () => { current = false; };
  }, [vaultId]);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await work();
      onChange();
    } catch (e) {
      setError(typeof e === "string" ? e : "That did not work.");
    } finally {
      setBusy(false);
    }
  };
  const save = () => run(async () => {
    setKeyState(await window.electronAPI.s3SaveKey!(vaultId, typed));
    setTyped("");
  });
  const forget = () => run(async () => {
    await window.electronAPI.s3ForgetKey!(vaultId);
    setKeyState("none");
  });
  const hasKey = keyState === "saved" || keyState === "session";

  return (
    <>
      <Row label="Secret access key" desc={KEY_TEXT[keyState ?? "none"]}>
        <div className="ai-key">
          <input
            className="st-text-input"
            type="password"
            autoComplete="off"
            spellCheck={false}
            aria-label="Secret access key"
            value={typed}
            placeholder={hasKey ? "••••••••••••" : "Paste the key"}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && typed.trim() && !busy) void save(); }}
          />
          {typed.trim() || !hasKey
            ? <button type="button" className="st-test-btn" disabled={busy || !typed.trim()} onClick={() => { void save(); }}>Save</button>
            : <button type="button" className="st-test-btn" disabled={busy} onClick={() => { void forget(); }}>Remove</button>}
        </div>
      </Row>
      {error && <div className="ai-error" role="alert">{error}</div>}
    </>
  );
}

interface S3SyncSettingsProps {
  vaultId: string;
  config: S3SyncConfig;
  /** Given the changed settings, or nothing when only the key was changed. */
  onChange: (config?: S3SyncConfig) => void;
}

/** Settings > Sync, for S3 storage (issue 163). */
export default function S3SyncSettings({ vaultId, config, onChange }: S3SyncSettingsProps) {
  const field = (name: keyof S3SyncConfig, label: string, desc: string, placeholder: string) => (
    <Row label={label} desc={desc}>
      <input
        type="text"
        className="st-text-input"
        aria-label={label}
        value={config[name]}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => onChange({ ...config, [name]: e.target.value })}
      />
    </Row>
  );
  return (
    <>
      {field("endpoint", "Endpoint", "The address of the storage service, from its page about S3 access.", "https://s3.eu-west-1.amazonaws.com")}
      {field("bucket", "Bucket", "The name of a bucket you have made there. Noteriv does not make one.", "my-notes")}
      {field("region", "Region", "Can be empty for Amazon S3, Cloudflare R2 and Backblaze B2. For a server of your own, empty means us-east-1.", "Automatic")}
      {field("accessKeyId", "Access key ID", "Of a key that may list, read, write and delete in this bucket. One made for this bucket alone is safest.", "")}
      <SecretKey vaultId={vaultId} onChange={() => onChange()} />
      {field(
        "prefix",
        "Folder in the bucket",
        "A folder for this vault only: every note and attachment in it is brought into the vault. Empty for the whole bucket.",
        "The whole bucket",
      )}
    </>
  );
}
