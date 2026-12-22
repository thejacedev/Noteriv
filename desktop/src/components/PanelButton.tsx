"use client";

import type { ReactNode } from "react";

/** The side panels that have a button: in the ribbon, or in the title bar (issue 115). */
export type PanelWithButton = "outline" | "calendar" | "tags" | "bookmarks" | "note properties";

export interface PanelToggle {
  shown: boolean;
  onToggle: () => void;
}

/** The order of the buttons in the title bar. */
export const PANELS_WITH_BUTTON: readonly PanelWithButton[] = ["outline", "calendar", "tags", "bookmarks", "note properties"];

const TITLES: Record<PanelWithButton, string> = {
  outline: "Outline",
  calendar: "Calendar",
  tags: "Tags",
  bookmarks: "Bookmarks",
  "note properties": "Note properties",
};

const ICONS: Record<PanelWithButton, ReactNode> = {
  // Lines of a note, each level further in.
  outline: (
    <path d="M2.5 3.5h7M5.5 7h7M5.5 10h5.5M2.5 13h7" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
  ),
  calendar: (
    <>
      <rect x="2" y="3" width="12" height="11" rx="1.5" stroke="currentColor" strokeWidth="1.2" />
      <path d="M2 7h12" stroke="currentColor" strokeWidth="1.2" />
      <path d="M5 1.5v3M11 1.5v3" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
      <circle cx="5.5" cy="10" r="1" fill="currentColor" />
      <circle cx="8" cy="10" r="1" fill="currentColor" />
      <circle cx="10.5" cy="10" r="1" fill="currentColor" />
    </>
  ),
  tags: (
    <path d="M6.2 2.5L4.8 13.5M11.2 2.5L9.8 13.5M2.8 6h11M2.2 10h11" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
  ),
  bookmarks: (
    <path d="M8 2l1.8 3.7 4 .6-2.9 2.8.7 4L8 11.2 4.4 13.1l.7-4L2.2 6.3l4-.6L8 2z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
  ),
  // A list of names and values (issue 66).
  "note properties": (
    <>
      <rect x="2" y="2.5" width="12" height="11" rx="1.5" stroke="currentColor" strokeWidth="1.2" />
      <path d="M4.5 6h2M4.5 8.5h2M4.5 11h2M8.5 6h3M8.5 8.5h3M8.5 11h3" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    </>
  ),
};

interface PanelButtonProps extends PanelToggle {
  panel: PanelWithButton;
  place: "ribbon" | "titlebar";
}

/** Opens and closes one side panel, and is lit while it is open. */
export default function PanelButton({ panel, place, shown, onToggle }: PanelButtonProps) {
  const size = place === "ribbon" ? 16 : 14;
  return (
    <button
      className={`${place}-btn${shown ? ` ${place}-btn-active` : ""}`}
      title={TITLES[panel]}
      aria-pressed={shown}
      onClick={onToggle}
    >
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none">{ICONS[panel]}</svg>
    </button>
  );
}
