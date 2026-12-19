"use client";

import { useEffect, useRef, useState } from "react";
import { confirmDialog } from "@/components/ConfirmDialog";
import { selfHostError, type SelfHostStatus } from "@/lib/selfhost";
import styles from "./SelfHostSettings.module.css";

export interface SelfHostControls {
  selfHostStatus?: SelfHostStatus;
  onSelfHostChange: (id: string, connected: boolean) => Promise<void>;
  onSelfHostSync: () => Promise<void>;
}

interface Props extends SelfHostControls {
  vault: Vault;
  enabled: boolean;
  blocked: boolean;
}

function CopyField({ label, value, secret = true }: { label: string; value: string; secret?: boolean }) {
  const [visible, setVisible] = useState(false);
  const [copied, setCopied] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!visible && !copied) return;
    const hide = () => { setVisible(false); setCopied(false); };
    const timeout = window.setTimeout(hide, visible ? 45000 : 2500);
    window.addEventListener("blur", hide);
    return () => { window.clearTimeout(timeout); window.removeEventListener("blur", hide); };
  }, [visible, copied]);
  return (
    <div className={styles.field}>
      <span>{label}</span>
      <div className={styles.actions}>
        <input ref={input} className="st-text-input" aria-label={label} type={!secret || visible ? "text" : "password"} readOnly
          value={value} onFocus={event => event.currentTarget.select()} autoComplete="off" />
        {secret && <button type="button" className="st-test-btn" onClick={() => setVisible(!visible)}>{visible ? "Hide" : "Show"}</button>}
        <button type="button" className="st-test-btn" onClick={async () => {
          try { await navigator.clipboard.writeText(value); setCopied(true); }
          catch {
            setVisible(true);
            requestAnimationFrame(() => { input.current?.focus(); input.current?.select(); });
          }
        }}>{copied ? "Copied" : secret ? "Copy" : "Copy hash"}</button>
      </div>
    </div>
  );
}

export default function SelfHostSettings({ vault, enabled, blocked, selfHostStatus: status, onSelfHostChange, onSelfHostSync }: Props) {
  const [info, setInfo] = useState<SelfHostInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [url, setUrl] = useState("");
  const [token, setToken] = useState("");
  const [generated, setGenerated] = useState<[string, string] | null>(null);
  const [key, setKey] = useState("");
  const [create, setCreate] = useState(false);
  const [remember, setRemember] = useState(true);
  const [savedKey, setSavedKey] = useState("");
  const [history, setHistory] = useState<SelfHostRevision[] | null>(null);
  // The server sends up to 100 revisions at a time and keeps only recent ones:
  // a shorter page means there is nothing older to ask for.
  const [olderLeft, setOlderLeft] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState("");
  const busy = !!pending || !!status?.busy;
  const revision = status?.revision ?? info?.revision;

  useEffect(() => {
    let current = true;
    window.electronAPI.selfHostInfo(vault.id).then(connection => {
      if (!current) return;
      setInfo(connection);
      setRemember(!connection?.sessionOnly);
      if (connection) setUrl(connection.url);
      if (connection?.needsUnlock || (enabled && !connection)) setEditing(true);
    }).catch(e => { if (current) setError(selfHostError(e)); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [vault.id, enabled]);

  useEffect(() => {
    if (!savedKey) return;
    const clear = () => setSavedKey("");
    const timer = window.setTimeout(clear, 45000);
    window.addEventListener("blur", clear);
    return () => { window.clearTimeout(timer); window.removeEventListener("blur", clear); };
  }, [savedKey]);

  async function run(label: string, work: () => Promise<void>) {
    setPending(label);
    setError("");
    setNotice("");
    try { await work(); }
    catch (e) { setError(selfHostError(e)); }
    finally { setPending(""); }
  }

  function reset() {
    setGenerated(null);
    setToken("");
    setKey("");
    setCreate(false);
    setSavedKey("");
    setHistory(null);
    setEditing(false);
  }

  const link = () => run("Connecting…", async () => {
    const connection = await window.electronAPI.selfHostLink({
      vaultId: vault.id, url: url.trim(), token: token.trim(), key: key.trim(), create, remember,
    });
    setInfo(connection);
    await onSelfHostChange(vault.id, true);
    reset();
    await onSelfHostSync();
  });

  const disconnect = () => run("Disconnecting…", async () => {
    if (!await confirmDialog({
      title: "Disconnect SelfHost?",
      message: "Save the vault key first. This removes the key and token from this computer. Your local notes and server history stay in place.",
      confirmLabel: "Disconnect", danger: true,
    })) return;
    await window.electronAPI.selfHostDisconnect(vault.id);
    await onSelfHostChange(vault.id, false);
    reset();
    setInfo(null);
    setUrl("");
  });

  const generateDevice = () => run("Generating…", async () => {
    const pair = await window.electronAPI.selfHostGenerate(true);
    setGenerated(pair);
    if (editing) setToken(pair[0]);
  });

  const deviceDetails = generated && (
    <div className={styles.details}>
      <CopyField label={editing ? "New device token" : "Token for another device"} value={generated[0]} />
      <CopyField label="Server hash" value={generated[1]} secret={false} />
      <p>Add only the hash to <code>DEVICE_HASHES</code> on your server. Separate hashes with commas. Keep the token private on the device that will use it.</p>
      {!editing && <button type="button" className="st-test-btn" onClick={() => setGenerated(null)}>Done</button>}
    </div>
  );

  return (
    <div className={styles.section}>
      <div className="st-group-label">Notervv SelfHost</div>
      <div className={styles.heading}>
        <div>
          <div className="st-row-label">{info ? info.url : "End-to-end encrypted sync"}</div>
          <p>{info
            ? `${vault.name} · ${revision ? "Revision " + revision : "Connected"}`
            : blocked ? "Remove the Git remote and set the additional provider to None before connecting."
            : "Sync files and filenames privately across your computers and phones. Each vault has its own key."}</p>
        </div>
        {!loading && !editing && !info && !blocked && (
          <button type="button" className="st-test-btn" onClick={() => setEditing(true)}>Connect</button>
        )}
        {info && !editing && !blocked && (
          <button type="button" className={styles.primary} disabled={busy} onClick={() => run("Syncing…", async () => {
            if (!enabled) await onSelfHostChange(vault.id, true);
            setHistory(null);
            await onSelfHostSync();
          })}>{enabled ? "Sync now" : "Resume sync"}</button>
        )}
      </div>
      {info?.sessionOnly && (
        <p className={styles.warning}>Credentials are saved for this session only. Keep the key and token privately. You’ll need to enter them again after restarting Noteriv.</p>
      )}
      {editing && !blocked && (
        <fieldset className={styles.form} disabled={busy}>
          <label className={styles.field}>
            Server URL
            <input className="st-text-input" readOnly={!!info} type="url" value={url} placeholder="https://sync.example.com"
              spellCheck={false} autoComplete="off" onChange={e => setUrl(e.target.value)} />
          </label>
          <div className={styles.field}>
            <label htmlFor="selfhost-device-token">Device token</label>
            <div className={styles.actions}>
              <input id="selfhost-device-token" type="password" className="st-text-input" value={token} placeholder="nd1_…"
                autoComplete="new-password" onChange={e => { setToken(e.target.value); setGenerated(null); }} />
              <button type="button" className="st-test-btn" onClick={generateDevice}>Generate token</button>
            </div>
          </div>
          {deviceDetails}
          {create ? (
            <>
              <CopyField label="New vault key" value={key} />
              <p className={styles.warning}>Save this key in a password manager before syncing. It opens this vault on your other devices. The server cannot recover it.</p>
            </>
          ) : (
            <label className={styles.field}>
              Existing vault key
              <input type="password" className="st-text-input" placeholder="nv1_…" value={key} autoComplete="new-password"
                onChange={e => setKey(e.target.value)} />
            </label>
          )}
          {!info && <button type="button" className={styles.link} onClick={() => run("Preparing…", async () => {
            if (!create) setKey((await window.electronAPI.selfHostGenerate(false))[0]);
            setCreate(!create);
          })}>{create ? "Join an existing vault instead" : "Generate a key for a new vault"}</button>}
          {(!info || info.sessionOnly) && (
            <label className={styles.remember}>
              <input type="checkbox" checked={remember} onChange={event => setRemember(event.target.checked)} />
              Remember credentials in the system keyring
            </label>
          )}
          {!remember && <p className={styles.warning}>Save your token and key privately. This session ends when you quit Noteriv.</p>}
          <p>{create ? "Uploads" : "Merges"} supported notes and attachments in “{vault.name}”. Hidden folders stay local. The limit is 32 MiB per file.</p>
          <div className={styles.actions}>
            <button type="button" className={styles.primary} onClick={link} disabled={!url.trim() || !token.trim() || !key.trim()}>
              {info ? "Save and sync" : create ? "Create vault and sync" : "Join vault and sync"}
            </button>
            <button type="button" className="st-test-btn" onClick={() => { reset(); setError(""); }}>Cancel</button>
          </div>
          {remember && pending === "Connecting…" && <p>Unlock the system keyring if prompted.</p>}
        </fieldset>
      )}
      {info && !editing && (
        <>
          <div className={styles.actions}>
            <button className="st-test-btn" disabled={busy} type="button" onClick={() => run("Loading history…", async () => {
              const rows = history ? null : await window.electronAPI.selfHostHistory(vault.id);
              setOlderLeft(rows?.length === 100);
              setHistory(rows);
            })}>{history ? "Hide history" : "Version history"}</button>
            <button className="st-test-btn" disabled={busy} type="button" onClick={() => run("Unlocking…", async () => {
              setSavedKey(savedKey ? "" : await window.electronAPI.selfHostReveal(vault.id) ?? "");
            })}>{savedKey ? "Hide key" : "View vault key"}</button>
            <button className="st-test-btn" disabled={busy} type="button" onClick={generateDevice}>New device token</button>
          </div>
          {savedKey && <CopyField label="Private vault key" value={savedKey} />}
          {deviceDetails}
          {history && (
            <div className={styles.details}>
              <p>Choose a revision and a folder outside your vaults. Recovery creates a separate copy and leaves your current files intact.</p>
              <div className={styles.history}>
                {history.map(row => (
                  <div key={row.revision} className={styles.heading}>
                    <span>Revision {row.revision} · {new Date(row.created).toLocaleString()}</span>
                    <button className="st-test-btn" type="button" disabled={busy} onClick={() => run("Recovering…", async () => {
                      const folder = await window.electronAPI.selfHostRestore(vault.id, row.revision);
                      if (folder) setNotice("Recovered to " + folder);
                    })}>Recover copy…</button>
                  </div>
                ))}
                {olderLeft && !!history.length && history[history.length - 1].revision > 1 && (
                  <button type="button" className={styles.link} disabled={busy} onClick={() => run("Loading…", async () => {
                    const older = await window.electronAPI.selfHostHistory(vault.id, history[history.length - 1].revision);
                    setOlderLeft(older.length === 100);
                    setHistory([...history, ...older]);
                  })}>Older revisions</button>
                )}
              </div>
            </div>
          )}
          <div className={styles.actions}>
            <button type="button" className={styles.link} disabled={busy} onClick={() => { reset(); setEditing(true); }}>Update credentials</button>
            <button type="button" className={styles.link} disabled={busy} onClick={disconnect}>Disconnect</button>
          </div>
        </>
      )}
      {enabled && !info && !loading && !editing && <button type="button" className={styles.link} onClick={disconnect}>Clear missing connection</button>}
      <div aria-live="polite" className={`st-test-result ${error || status?.error ? "st-test-fail" : "st-test-ok"}`}>
        {pending || (status?.busy && "Syncing…") || error || notice || status?.error ||
          (status?.summary && `${status.summary} · ${status.lastSync?.toLocaleTimeString()}`)}
      </div>
    </div>
  );
}
