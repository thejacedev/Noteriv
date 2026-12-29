"use client";

import { useMemo, useState } from "react";
import type { SidebarPanel } from "@/lib/plugin-api";
import { pluginIcon } from "@/lib/plugin-icon";
import PluginMount from "@/components/PluginMount";

interface PluginSidebarPanelProps {
  panel: SidebarPanel;
  onClose: () => void;
}

export default function PluginSidebarPanel({ panel, onClose }: PluginSidebarPanelProps) {
  return (
    <div className="outline-panel plugin-panel">
      <div className="outline-header">
        <span className="outline-title">{panel.title}</span>
        <button onClick={onClose} className="outline-close" title="Close">
          <svg width="12" height="12" viewBox="0 0 12 12">
            <path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          </svg>
        </button>
      </div>
      <PluginMount render={panel.render} className="plugin-panel-body" />
    </div>
  );
}

/**
 * Ribbon icon for a plugin panel: an emoji or a symbol like "★", or a picture
 * (issue 168). Anything else, such as "list", gets a general icon, and so does
 * a picture that cannot be drawn.
 */
export function PluginPanelIcon({ icon }: { icon: string }) {
  const shown = useMemo(() => pluginIcon(icon), [icon]);
  const [broken, setBroken] = useState<string | null>(null);

  if (shown.kind === "text") return <span className="ribbon-glyph">{shown.text}</span>;
  if (shown.kind === "picture" && shown.src !== broken) {
    const onError = () => setBroken(shown.src);
    if (!shown.tinted) return <img className="ribbon-picture" src={shown.src} alt="" draggable={false} onError={onError} />;
    const mask = `url("${shown.src}")`;
    return (
      <span className="ribbon-picture ribbon-picture-tinted" style={{ maskImage: mask, WebkitMaskImage: mask }}>
        {/* Not seen: a mask does not say when it cannot be drawn, and a picture does. */}
        <img src={shown.src} alt="" hidden onError={onError} />
      </span>
    );
  }
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
      <rect x="2" y="2" width="12" height="12" rx="2" stroke="currentColor" strokeWidth="1.2" />
      <path d="M10 2v12" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}
