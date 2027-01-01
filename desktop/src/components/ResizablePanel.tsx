"use client";

import { useCallback, useRef, useState } from "react";
import { PANEL_MAX_WIDTH, PANEL_MIN_WIDTH, clampPanelWidth, savedPanelWidth } from "@/lib/panel-width";
import "../styles/resizable-panel.css";

/** A right-hand panel whose left edge drags to resize it; double-click resets it. */
export default function ResizablePanel({
  id,
  defaultWidth,
  children,
}: {
  id: string;
  defaultWidth: number;
  children: React.ReactNode;
}) {
  const storageKey = `noteriv-panel-width:${id}`;
  const [width, setWidth] = useState(() => {
    if (typeof window === "undefined") return defaultWidth;
    try {
      return savedPanelWidth(localStorage.getItem(storageKey), defaultWidth);
    } catch {
      return defaultWidth;
    }
  });
  const widthRef = useRef(width);

  const applyWidth = useCallback((next: number) => {
    const clamped = clampPanelWidth(next, defaultWidth);
    widthRef.current = clamped;
    setWidth(clamped);
  }, [defaultWidth]);

  const remember = useCallback(() => {
    try {
      localStorage.setItem(storageKey, String(widthRef.current));
    } catch {}
  }, [storageKey]);

  const handleResizeStart = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    // An HTML page beside the panel is a document of its own, which would take the pointer.
    e.currentTarget.setPointerCapture(e.pointerId);
    const startX = e.clientX;
    const startWidth = widthRef.current;
    const handleMove = (event: PointerEvent) => {
      applyWidth(startWidth + startX - event.clientX);
    };
    const cleanup = () => {
      document.removeEventListener("pointermove", handleMove);
      document.removeEventListener("pointerup", cleanup);
      document.removeEventListener("pointercancel", cleanup);
      window.removeEventListener("blur", cleanup);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      remember();
    };
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    document.addEventListener("pointermove", handleMove);
    document.addEventListener("pointerup", cleanup);
    document.addEventListener("pointercancel", cleanup);
    window.addEventListener("blur", cleanup);
  };

  return (
    <div className="resizable-panel" data-panel={id} style={{ width }}>
      {children}
      <div
        className="sidebar-resize-handle resizable-panel-handle"
        role="separator"
        aria-label={`Resize ${id.replace(/-/g, " ")} panel`}
        aria-orientation="vertical"
        aria-valuemin={PANEL_MIN_WIDTH}
        aria-valuemax={PANEL_MAX_WIDTH}
        aria-valuenow={width}
        tabIndex={0}
        onPointerDown={handleResizeStart}
        onDoubleClick={() => {
          applyWidth(defaultWidth);
          remember();
        }}
        onKeyDown={(e) => {
          if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
          e.preventDefault();
          applyWidth(widthRef.current + (e.key === "ArrowLeft" ? 10 : -10));
          remember();
        }}
      />
    </div>
  );
}
