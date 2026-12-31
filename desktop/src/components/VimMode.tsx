"use client";

import { useSyncExternalStore } from "react";
import { currentVimMode, onVimModeChange } from "@/lib/vim-store";

/** The mode Vim's keys are in, while an editor has them (issue 146). */
export default function VimMode() {
  const mode = useSyncExternalStore(onVimModeChange, currentVimMode, () => null);
  return mode && <span className="font-semibold text-[var(--accent)]" title="Vim mode">{mode}</span>;
}
