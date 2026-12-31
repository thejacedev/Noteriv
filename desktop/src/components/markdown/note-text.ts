/**
 * A note's text drawn outside an editor: on a canvas card, in the preview
 * under the pointer, and on the home screen.
 */

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { drawTaskBoxes, truncateEmbed, unescapeHtml } from "@/lib/embed-utils";
import { MEDIA_ELEMENT, markdownToHTML } from "@/lib/markdown-to-html";
import { extraMarks, onExtraMarksChange } from "@/lib/extra-marks";
import { sanitizeHtml } from "@/lib/sanitize-html";
import { onLinkIndexChange } from "@/lib/vault-links";
import { localImageTag, vaultImagePath } from "./renderers/images";
import { linkOpenTag } from "./renderers/links";
import { localMediaTag, playerOrNote } from "./renderers/media-player";

/**
 * The text of a note, read once it is wanted and again each time the
 * file changes. undefined while it has not been read, null when it cannot be.
 */
export function useNoteText(absolutePath: string | null, wanted: boolean): string | null | undefined {
  const [loaded, setLoaded] = useState<{ path: string; text: string | null } | null>(null);
  const [changes, setChanges] = useState(0);

  useEffect(() => {
    if (!absolutePath || !wanted) return;
    let gone = false;
    (window.electronAPI?.readFile(absolutePath) ?? Promise.resolve(null))
      .catch(() => null)
      .then((text) => {
        if (!gone) setLoaded({ path: absolutePath, text });
      });
    return () => {
      gone = true;
    };
  }, [absolutePath, wanted, changes]);

  useEffect(() => {
    if (!absolutePath) return;
    const mine = absolutePath.replace(/\\/g, "/");
    return window.electronAPI?.onVaultChanged?.((changed) => {
      if (changed.replace(/\\/g, "/") === mine) setChanges((n) => n + 1);
    });
  }, [absolutePath]);

  return loaded && loaded.path === absolutePath ? loaded.text : undefined;
}

/**
 * A note's markdown as HTML, to be shown outside an editor. Note text is not trusted (a vault is
 * synced from other machines), so the result always goes through the sanitizer.
 * The paths in it start from the folder of `notePath`. A link has nothing to follow by itself: the
 * app's click handler opens it, and the element around needs `NOTE_PATH_ATTRIBUTE` for that.
 */
export function noteHtml(markdown: string, vaultPath: string, notePath: string, mostLines = 300): string {
  const { text, hiddenLines } = truncateEmbed(markdown, mostLines);
  let html = drawTaskBoxes(markdownToHTML(text));

  // The converter leaves wiki links as text. Make them the links the app's
  // click handler opens, the same way an embedded note does.
  html = html.replace(/!?\[\[([^\]|<>]+)(?:\|([^\]<>]+))?\]\]/g, (_all, target: string, alias?: string) => {
    return `<span class="md-wikilink" data-target="${target}">${alias ?? target}</span>`;
  });
  html = html.replace(/<a href="([^"]*)">/g, (_all, href: string) => linkOpenTag(unescapeHtml(href)));

  // Images given by a path inside the vault are loaded the way the editor loads them.
  html = html.replace(/<img src="([^"]*)" alt="([^"]*)"[^>]*>/g, (all, src: string, alt: string) => {
    if (/^(https?:|data:|file:)/i.test(src)) return all;
    const absolute = vaultImagePath(vaultPath, notePath, unescapeHtml(src));
    return absolute ? localImageTag(absolute, unescapeHtml(alt), "", "md-embed-img") : all;
  });

  // So are sound and video: a player that reads the file when it is started.
  html = html.replace(MEDIA_ELEMENT, (all, kind: "audio" | "video", src: string, label: string) => {
    const name = unescapeHtml(label) || unescapeHtml(src).split("/").pop() || "";
    if (/^(https?:|data:|file:)/i.test(src)) return playerOrNote(all, name);
    const absolute = vaultImagePath(vaultPath, notePath, unescapeHtml(src));
    return absolute ? localMediaTag(absolute, kind, name) : playerOrNote(all, name);
  });

  if (hiddenLines > 0) {
    html += `<div class="embed-truncated">… ${hiddenLines} more lines</div>`;
  }
  return sanitizeHtml(html);
}

/** `noteHtml`, drawn again when spoilers or underline are switched, and when the vault's files change. */
export function useNoteHtml(markdown: string | null, vaultPath: string, notePath: string, mostLines?: number): string {
  const marks = useSyncExternalStore(onExtraMarksChange, extraMarks, extraMarks);
  const [files, setFiles] = useState(0);
  useEffect(() => onLinkIndexChange(() => setFiles((n) => n + 1)), []);
  return useMemo(
    () => (markdown ? noteHtml(markdown, vaultPath, notePath, mostLines) : ""),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [markdown, vaultPath, notePath, mostLines, marks, files]
  );
}
