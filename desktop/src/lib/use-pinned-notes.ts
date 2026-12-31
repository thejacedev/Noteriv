import { useCallback, useEffect, useRef, useState } from "react";
import { parsePinnedNotes, serializePinnedNotes, type PinnedNote } from "./pinned-notes";

const NONE: PinnedNote[] = [];

/**
 * The notes pinned to a vault's home screen, read when the vault opens and
 * when `tick` says its files changed, and written back when they change. A
 * change made before they are read is not taken: it would replace them.
 */
export function usePinnedNotes(vaultPath: string | null, tick: number) {
  const [loaded, setLoaded] = useState<{ vault: string; notes: PinnedNote[] } | null>(null);
  /** The file as it is on disk, written as the app writes it. Null when there is none. */
  const onDisk = useRef<{ vault: string; text: string | null }>({ vault: "", text: null });

  useEffect(() => {
    if (!vaultPath || !window.electronAPI) return;
    let gone = false;
    window.electronAPI.readFile(`${vaultPath}/.noteriv/pinned-notes.json`).then((text) => {
      if (gone) return;
      const notes = parsePinnedNotes(text);
      onDisk.current = { vault: vaultPath, text: text === null ? null : serializePinnedNotes(notes) };
      setLoaded({ vault: vaultPath, notes });
    }).catch(() => {});
    return () => { gone = true; };
  }, [vaultPath, tick]);

  useEffect(() => {
    if (!loaded || loaded.vault !== vaultPath || onDisk.current.vault !== vaultPath) return;
    const next = serializePinnedNotes(loaded.notes);
    if (next === onDisk.current.text || (onDisk.current.text === null && loaded.notes.length === 0)) return;
    const timer = setTimeout(async () => {
      await window.electronAPI.createDir(`${vaultPath}/.noteriv`);
      if (await window.electronAPI.writeFile(`${vaultPath}/.noteriv/pinned-notes.json`, next)) {
        onDisk.current = { vault: vaultPath, text: next };
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [loaded, vaultPath]);

  const change = useCallback((to: (notes: PinnedNote[]) => PinnedNote[]) => {
    setLoaded((now) => {
      if (!now) return now;
      const notes = to(now.notes);
      return notes === now.notes ? now : { ...now, notes };
    });
  }, []);

  const ready = loaded !== null && loaded.vault === vaultPath;
  return { pinned: ready ? loaded.notes : NONE, pinnedReady: ready, changePins: change };
}
