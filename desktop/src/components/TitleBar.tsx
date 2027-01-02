"use client";

import { useState, useEffect, useCallback, useSyncExternalStore } from "react";
import { tabsInShownOrder } from "@/lib/tab-order";
import VaultSwitcher from "./VaultSwitcher";
import ContextMenu, { ContextMenuItem } from "./ContextMenu";
import { TAB_DRAG } from "@/lib/drag-kinds";
import { hoverPreviewsShown, onHoverPreviewsChange, previewKind } from "@/lib/hover-previews";
import { tabKindOf } from "@/lib/tab-kind";
import { canHoldFavorite } from "@/lib/bookmarks-in-notes";
import type { HomePins } from "@/lib/pinned-notes";
import PanelButton, { PANELS_WITH_BUTTON, type PanelToggle, type PanelWithButton } from "./PanelButton";

interface Tab {
  filePath: string;
  name: string;
  isDirty: boolean;
  /** The emoji in the note's `icon` property, when icons are shown (issue 111). */
  icon?: string | null;
  /** The colour in the note's `color` property, when colours are shown (issue 116). */
  color?: string | null;
}

interface TitleBarProps {
  tabs: Tab[];
  activeTab: string | null;
  vaults: Vault[];
  activeVault: Vault | null;
  sidebarCollapsed: boolean;
  viewMode: "live" | "source" | "view" | "split" | "mindmap";
  pinnedTabs: Set<string>;
  onTabSelect: (filePath: string) => void;
  onTabClose: (filePath: string) => void;
  onTabReorder: (from: number, to: number) => void;
  onToggleSidebar: () => void;
  onViewModeChange: (mode: "live" | "source" | "view" | "split" | "mindmap") => void;
  // Hidden for non-markdown tabs (canvas/pdf/drawing), and with no tab open. Defaults to shown.
  showViewModes?: boolean;
  /** Off for an HTML file, which is only read or edited as text (issue 119). */
  showLiveMode?: boolean;
  /** Split and Mindmap: off for an HTML file and for a board (issues 171 and 164). */
  showNoteModes?: boolean;
  onNewFile: () => void;
  onSave: () => void;
  onOpenSettings: () => void;
  onSwitchVault: (id: string) => void;
  onCreateVault: () => void;
  onDeleteVault: (id: string) => void;
  onChangeVaultIcon?: (vault: Vault, at: { x: number; y: number }) => void;
  /** The notes on the home screen, where they are shown (issue 181). */
  homePins?: HomePins;
  onTogglePin: (filePath: string) => void;
  onCloseOtherTabs?: () => void;
  onCloseAllTabs?: () => void;
  onCloseTabsToRight?: (filePath: string) => void;
  onRevealInSidebar?: (filePath: string) => void;
  onCopyPath?: (filePath: string) => void;
  onSplitRight?: (filePath: string) => void;
  /** Leave the tab bar out (issue 89: hidden while fewer than two tabs are open). */
  hideTabBar?: boolean;
  /** The side panels' buttons, when they are here and not in the ribbon. The view modes are then in the middle (issue 115). */
  panels?: Partial<Record<PanelWithButton, PanelToggle>> | null;
}

export default function TitleBar({
  tabs,
  activeTab,
  vaults,
  activeVault,
  sidebarCollapsed,
  viewMode,
  pinnedTabs,
  onTabSelect,
  onTabClose,
  onTabReorder,
  onToggleSidebar,
  onViewModeChange,
  showViewModes = true,
  showLiveMode = true,
  showNoteModes = true,
  onNewFile,
  onSave,
  onOpenSettings,
  onSwitchVault,
  onCreateVault,
  onDeleteVault,
  onChangeVaultIcon,
  homePins,
  onTogglePin,
  onCloseOtherTabs,
  onCloseAllTabs,
  onCloseTabsToRight,
  onRevealInSidebar,
  onCopyPath,
  onSplitRight,
  hideTabBar = false,
  panels = null,
}: TitleBarProps) {
  const [isMaximized, setIsMaximized] = useState(false);
  const [platform, setPlatform] = useState("linux");
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);
  const [tabContextMenu, setTabContextMenu] = useState<{ x: number; y: number; filePath: string } | null>(null);
  const [pathContextMenu, setPathContextMenu] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (!window.electronAPI) return;
    window.electronAPI.windowIsMaximized().then(setIsMaximized);
    window.electronAPI.getPlatform().then(setPlatform);
  }, []);

  const handleMinimize = () => window.electronAPI?.windowMinimize();
  const handleMaximize = async () => {
    const maximized = await window.electronAPI?.windowMaximize();
    setIsMaximized(!!maximized);
  };
  const handleClose = () => window.electronAPI?.windowClose();

  // Tab drag and drop
  const handleDragStart = (e: React.DragEvent, idx: number) => {
    setDragIdx(idx);
    e.dataTransfer.effectAllowed = "move";
    // Not as text, which would be typed into a note the tab is let go over.
    e.dataTransfer.setData(TAB_DRAG, String(idx));
  };

  const handleDragOver = (e: React.DragEvent, idx: number) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    setDragOverIdx(idx);
  };

  const handleDrop = (e: React.DragEvent, idx: number) => {
    e.preventDefault();
    if (dragIdx !== null && dragIdx !== idx) {
      onTabReorder(dragIdx, idx);
    }
    setDragIdx(null);
    setDragOverIdx(null);
  };

  const handleDragEnd = () => {
    setDragIdx(null);
    setDragOverIdx(null);
  };

  const isMac = platform === "darwin";
  const isWindows = platform === "win32";
  const displayedPath = activeTab || activeVault?.path || "Noteriv";

  // Pinned first, then unpinned, each in its own order. The tab keys count
  // tabs the same way.
  const sortedTabs = tabsInShownOrder(tabs, pinnedTabs);
  const previews = useSyncExternalStore(onHoverPreviewsChange, hoverPreviewsShown, () => false);

  const handleTabContextMenu = useCallback((e: React.MouseEvent, filePath: string) => {
    e.preventDefault();
    e.stopPropagation();
    setTabContextMenu({ x: e.clientX, y: e.clientY, filePath });
  }, []);

  const getTabContextMenuItems = useCallback((): ContextMenuItem[] => {
    if (!tabContextMenu) return [];
    const fp = tabContextMenu.filePath;
    const isPinned = pinnedTabs.has(fp);
    const items: ContextMenuItem[] = [
      {
        label: isPinned ? "Unpin Tab" : "Pin Tab",
        onClick: () => onTogglePin(fp),
      },
      ...(homePins && canHoldFavorite(fp) ? [{
        label: homePins.has(fp) ? "Unpin from Home Screen" : "Pin to Home Screen",
        onClick: () => homePins.toggle(fp),
      }] : []),
      { label: "", separator: true, onClick: () => {} },
      {
        label: "Close Tab",
        onClick: () => onTabClose(fp),
      },
      {
        label: "Close Other Tabs",
        onClick: () => {
          onTabSelect(fp);
          onCloseOtherTabs?.();
        },
      },
      {
        label: "Close Tabs to the Right",
        onClick: () => onCloseTabsToRight?.(fp),
      },
      {
        label: "Close All Tabs",
        onClick: () => onCloseAllTabs?.(),
      },
      { label: "", separator: true, onClick: () => {} },
      // The split pane holds text, so a PDF or a drawing is not offered this.
      ...(tabKindOf(fp) ? [] : [{
        label: "Open in Split",
        onClick: () => onSplitRight?.(fp),
      }]),
      {
        label: "Reveal in Sidebar",
        onClick: () => onRevealInSidebar?.(fp),
      },
      {
        label: "Copy File Path",
        onClick: () => {
          onCopyPath?.(fp);
        },
      },
    ];
    return items;
  }, [tabContextMenu, pinnedTabs, onTogglePin, onTabClose, onTabSelect, onCloseOtherTabs, onCloseAllTabs, onCloseTabsToRight, onRevealInSidebar, onCopyPath, onSplitRight, homePins]);

  const viewModes = showViewModes ? (
    <div className="view-toggle">
      {showLiveMode && (
        <button
          onClick={() => onViewModeChange("live")}
          className={`view-toggle-btn ${viewMode === "live" ? "vt-active" : ""}`}
          title="Live: the note is rendered as you write, and the line with the cursor shows its markdown"
        >
          Live
        </button>
      )}
      <button
        onClick={() => onViewModeChange("view")}
        className={`view-toggle-btn ${viewMode === "view" ? "vt-active" : ""}`}
        title="Preview: the finished note, to read and not to edit"
      >
        Preview
      </button>
      <button
        onClick={() => onViewModeChange("source")}
        className={`view-toggle-btn ${viewMode === "source" ? "vt-active" : ""}`}
      >
        Source
      </button>
      {showNoteModes && (
        <button
          onClick={() => onViewModeChange("split")}
          className={`view-toggle-btn ${viewMode === "split" ? "vt-active" : ""}`}
          title="Split: the note's text on the left, and the finished note on the right"
        >
          Split
        </button>
      )}
      {showNoteModes && (
        <button
          onClick={() => onViewModeChange("mindmap")}
          className={`view-toggle-btn ${viewMode === "mindmap" ? "vt-active" : ""}`}
          title="Mindmap: the note's headings as a map. A click on one shows the text under it"
        >
          Mindmap
        </button>
      )}
    </div>
  ) : null;

  return (
    <div className="titlebar">
      {/* Top row: controls */}
      <div className={`titlebar-controls${panels ? " titlebar-centered" : ""}`}>
        <div className="titlebar-side">
          {/* macOS traffic lights */}
          {isMac && (
            <div className="mac-controls">
              <button onClick={handleClose} className="mac-dot mac-close" title="Close" />
              <button onClick={handleMinimize} className="mac-dot mac-min" title="Minimize" />
              <button onClick={handleMaximize} className="mac-dot mac-max" title="Maximize" />
            </div>
          )}

          {/* Left: sidebar toggle + vault switcher */}
          <div className="titlebar-section" style={{ paddingLeft: isMac ? 0 : 8 }}>
            <button onClick={onToggleSidebar} className="titlebar-btn" title="Toggle Sidebar (Ctrl+B)">
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
                <rect x="1" y="2" width="5" height="12" rx="1" stroke="currentColor" strokeWidth="1.2" fill={sidebarCollapsed ? "none" : "rgba(137,180,250,0.12)"} />
                <rect x="7" y="2" width="8" height="12" rx="1" stroke="currentColor" strokeWidth="1.2" />
              </svg>
            </button>

            <div className="titlebar-divider" />

            <VaultSwitcher
              vaults={vaults}
              activeVault={activeVault}
              onSwitch={onSwitchVault}
              onCreateNew={onCreateVault}
              onDelete={onDeleteVault}
              onManageGit={() => {}}
              onChangeIcon={onChangeVaultIcon}
            />
          </div>

          {/* The current location, and room to drag the window by */}
          <div
            className="titlebar-path"
            title={displayedPath}
            onContextMenu={(e) => {
              e.preventDefault();
              if (displayedPath !== "Noteriv") setPathContextMenu({ x: e.clientX, y: e.clientY });
            }}
          >
            {displayedPath}
          </div>
        </div>

        {panels && viewModes}

        {/* Right: view modes or panel buttons, settings, window controls */}
        <div className="titlebar-section" style={{ paddingRight: 8 }}>
          {!panels && viewModes}

          {panels && (
            <>
              {PANELS_WITH_BUTTON.map((panel) => {
                const toggle = panels[panel];
                return toggle && <PanelButton key={panel} panel={panel} place="titlebar" {...toggle} />;
              })}
              <div className="titlebar-divider" />
            </>
          )}

          <button onClick={onOpenSettings} className="titlebar-btn" title="Settings (Ctrl+,)">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
              <circle cx="12" cy="12" r="3" />
            </svg>
          </button>

          {/* Windows/Linux window controls */}
          {!isMac && !isWindows && (
            <div className="win-controls">
              <button onClick={handleMinimize} className="win-btn" title="Minimize">
                <svg width="12" height="12" viewBox="0 0 12 12"><path d="M2 6h8" stroke="currentColor" strokeWidth="1.2" /></svg>
              </button>
              <button onClick={handleMaximize} className="win-btn" title="Maximize">
                {isMaximized ? (
                  <svg width="12" height="12" viewBox="0 0 12 12"><rect x="3" y="1" width="8" height="8" rx="1" stroke="currentColor" strokeWidth="1.2" fill="none" /><rect x="1" y="3" width="8" height="8" rx="1" stroke="currentColor" strokeWidth="1.2" fill="var(--bg-secondary)" /></svg>
                ) : (
                  <svg width="12" height="12" viewBox="0 0 12 12"><rect x="1.5" y="1.5" width="9" height="9" rx="1" stroke="currentColor" strokeWidth="1.2" fill="none" /></svg>
                )}
              </button>
              <button onClick={handleClose} className="win-btn win-btn-close" title="Close">
                <svg width="12" height="12" viewBox="0 0 12 12"><path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" strokeWidth="1.2" /></svg>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Tab bar */}
      {!hideTabBar && (
      <div className="tab-bar">
        {sortedTabs.map((tab, idx) => {
          const isActive = tab.filePath === activeTab;
          const isDragging = dragIdx === idx;
          const isDragOver = dragOverIdx === idx && dragIdx !== idx;
          const isPinned = pinnedTabs.has(tab.filePath);

          return (
            <div
              key={tab.filePath}
              draggable
              onDragStart={(e) => handleDragStart(e, idx)}
              onDragOver={(e) => handleDragOver(e, idx)}
              onDrop={(e) => handleDrop(e, idx)}
              onDragEnd={handleDragEnd}
              onClick={() => onTabSelect(tab.filePath)}
              // Middle-click closes the tab. mouseup rather than auxclick so it
              // works in every webview; mousedown is cancelled to stop autoscroll.
              onMouseDown={(e) => { if (e.button === 1) e.preventDefault(); }}
              onMouseUp={(e) => { if (e.button === 1) onTabClose(tab.filePath); }}
              onContextMenu={(e) => handleTabContextMenu(e, tab.filePath)}
              title={previews && previewKind(tab.filePath) ? undefined : tab.filePath}
              data-preview={previews && previewKind(tab.filePath) ? tab.filePath : undefined}
              data-preview-side="below"
              className={`tab${isActive ? " tab-active" : ""}${isDragging ? " tab-dragging" : ""}${isDragOver ? " tab-dragover" : ""}${isPinned ? " tab-pinned" : ""}`}
            >
              {isPinned && (
                <svg className="tab-pin-icon" width="10" height="10" viewBox="0 0 16 16" fill="none">
                  <path d="M9.5 2L14 6.5L10 10.5L8.5 14L2 7.5L5.5 6L9.5 2Z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
                  <path d="M5.5 10.5L2 14" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
                </svg>
              )}
              {tab.icon && <span className="tab-icon" aria-hidden="true">{tab.icon}</span>}
              <span className="tab-label" style={tab.color ? { color: tab.color } : undefined}>{tab.name}</span>
              {tab.isDirty && <span className="tab-dirty" />}
              {!isPinned && (
                <button
                  onClick={(e) => { e.stopPropagation(); onTabClose(tab.filePath); }}
                  className="tab-close"
                >
                  <svg width="10" height="10" viewBox="0 0 10 10"><path d="M2.5 2.5l5 5M7.5 2.5l-5 5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" /></svg>
                </button>
              )}
            </div>
          );
        })}

        {/* New tab */}
        <button onClick={onNewFile} className="tab-new" title="New File">
          <svg width="12" height="12" viewBox="0 0 12 12"><path d="M6 2v8M2 6h8" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" /></svg>
        </button>
      </div>
      )}

      {/* Tab context menu */}
      {tabContextMenu && (
        <ContextMenu
          x={tabContextMenu.x}
          y={tabContextMenu.y}
          items={getTabContextMenuItems()}
          onClose={() => setTabContextMenu(null)}
        />
      )}
      {pathContextMenu && (
        <ContextMenu
          x={pathContextMenu.x}
          y={pathContextMenu.y}
          items={[{ label: "Copy Path", onClick: () => onCopyPath?.(displayedPath) }]}
          onClose={() => setPathContextMenu(null)}
        />
      )}
    </div>
  );
}
