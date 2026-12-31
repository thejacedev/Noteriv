"use client";

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import ReadOnlyView from "./ReadOnlyView";
import type { LinePosition } from "@/lib/line-position";
import {
  buildMindmap,
  countUnder,
  firstLook,
  fitMap,
  foldableIds,
  keepInReach,
  layoutMindmap,
  pathToLine,
  sectionText,
  shownNodes,
  zoomAt,
  type Box,
  type MindmapLayout,
  type MindmapNode,
  type Size,
  type Viewpoint,
} from "@/lib/mindmap";
import "../styles/mindmap.css";

/** What the page can ask of the map that is on screen. */
export interface MindmapHandle {
  /** Bring the heading that a line is under into view, and mark it. */
  showLine(line: number): void;
  foldAll(): void;
  unfoldAll(): void;
}

interface MindmapViewProps {
  content: string;
  /** What the box in the middle says: the note's name. */
  title: string;
  notePath: string;
  /** Told the line of the heading that was picked, for the outline. */
  position?: LinePosition;
  /** Open the note itself at a line. */
  onOpenLine: (line: number) => void;
  /** Called with the way to steer the map once it is there, and with null when it goes. */
  onReady?: (handle: MindmapHandle | null) => void;
}

/** How each note's map was left, for as long as the app runs. */
const left = new Map<string, { folded: ReadonlySet<string>; look: Viewpoint | null }>();

/** The colors of the main branches, one after another. */
const BRANCH_COLORS = ["accent", "green", "peach", "mauve", "teal", "red", "yellow", "pink"];
const colorOf = (node: MindmapNode) => `var(--${node.branch < 0 ? "accent" : BRANCH_COLORS[node.branch % BRANCH_COLORS.length]})`;

const ZOOM_STEP = 1.2;
const NO_SIZE: Size = { width: 0, height: 0 };
const POPUP_WIDTH = 440;

interface TreeProps {
  nodes: { node: MindmapNode; parent: MindmapNode | null }[];
  layout: MindmapLayout | null;
  folded: ReadonlySet<string>;
  picked: string | null;
  onPick: (node: MindmapNode) => void;
  onFold: (node: MindmapNode) => void;
  onSizes: (sizes: Map<string, Size>) => void;
}

/** The headings and the lines between them. Not drawn again while the map is moved or zoomed. */
const MindmapTree = memo(function MindmapTree({ nodes, layout, folded, picked, onPick, onFold, onSizes }: TreeProps) {
  const treeRef = useRef<HTMLDivElement>(null);

  // The headings are laid out by the size they really have, which is known
  // once they are in the page. It changes with a font that comes in late.
  useLayoutEffect(() => {
    const tree = treeRef.current;
    if (!tree) return;
    const elements = Array.from(tree.querySelectorAll<HTMLElement>("[data-mm-id]"));
    const report = () => onSizes(new Map(elements.map((el) => [el.dataset.mmId ?? "", { width: el.offsetWidth, height: el.offsetHeight }])));
    report();
    const observer = new ResizeObserver(report);
    elements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [nodes, onSizes]);

  return (
    <div ref={treeRef}>
      <svg className="mm-lines" width="1" height="1" aria-hidden="true">
        {nodes.map(({ node, parent }) => {
          const to = layout?.boxes.get(node.id);
          const from = parent && layout?.boxes.get(parent.id);
          if (!from || !to) return null;
          const x1 = from.x + from.width;
          const y1 = from.y + from.height / 2;
          const y2 = to.y + to.height / 2;
          const bend = (to.x - x1) / 2;
          return <path key={node.id} d={`M${x1},${y1} C${x1 + bend},${y1} ${to.x - bend},${y2} ${to.x},${y2}`} style={{ stroke: colorOf(node) }} />;
        })}
      </svg>
      {nodes.map(({ node }) => {
        const box = layout?.boxes.get(node.id);
        const isFolded = folded.has(node.id);
        return (
          <div
            key={node.id}
            data-mm-id={node.id}
            className={`mm-node${node.level === 0 ? " mm-root" : node.children.length > 0 ? " mm-folds" : ""}${picked === node.id ? " mm-picked" : ""}`}
            style={{ left: box?.x ?? 0, top: box?.y ?? 0, visibility: box ? "visible" : "hidden", ["--mm" as string]: colorOf(node) }}
          >
            <button type="button" className="mm-label" dir="auto" onClick={() => onPick(node)}>
              {node.level > 0 && <span className="mm-level">H{node.level}</span>}
              <span className="mm-text">{node.text}</span>
            </button>
            {node.level > 0 && node.children.length > 0 && (
              <button
                type="button"
                className="mm-fold"
                aria-expanded={!isFolded}
                aria-label={`${isFolded ? "Unfold" : "Fold"} ${node.text}`}
                title={isFolded ? "Unfold" : "Fold"}
                onClick={() => onFold(node)}
              >
                {isFolded ? countUnder(node) : "−"}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
});

function findNode(root: MindmapNode, id: string | null): MindmapNode | null {
  if (id === null) return null;
  if (root.id === id) return root;
  for (const child of root.children) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

export default function MindmapView({ content, title, notePath, position, onOpenLine, onReady }: MindmapViewProps) {
  const viewRef = useRef<HTMLDivElement>(null);
  const root = useMemo(() => buildMindmap(content, title), [content, title]);
  const [folded, setFolded] = useState<ReadonlySet<string>>(() => left.get(notePath)?.folded ?? new Set());
  const [look, setLook] = useState<Viewpoint | null>(() => left.get(notePath)?.look ?? null);
  const [sizes, setSizes] = useState<Map<string, Size>>(() => new Map());
  const [viewSize, setViewSize] = useState<Size>(NO_SIZE);
  const [picked, setPicked] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [moving, setMoving] = useState(false);
  // A heading that is to be brought into view once it has a place.
  const [wanted, setWanted] = useState<string | null>(null);

  const nodes = useMemo(() => shownNodes(root, folded), [root, folded]);
  const layout = useMemo(
    () => (nodes.every(({ node }) => sizes.has(node.id)) ? layoutMindmap(root, folded, (node) => sizes.get(node.id) ?? NO_SIZE) : null),
    [nodes, root, folded, sizes],
  );

  useEffect(() => { left.set(notePath, { folded, look }); }, [notePath, folded, look]);

  const handleSizes = useCallback((next: Map<string, Size>) => {
    setSizes((prev) => {
      const same = prev.size === next.size && [...next].every(([id, size]) => prev.get(id)?.width === size.width && prev.get(id)?.height === size.height);
      return same ? prev : next;
    });
  }, []);

  useLayoutEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const measure = () => setViewSize({ width: view.clientWidth, height: view.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(view);
    return () => observer.disconnect();
  }, []);

  // Where the map is first shown, once its size and the view's are known.
  useLayoutEffect(() => {
    if (look || !layout || !viewSize.width) return;
    setLook(firstLook(layout, layout.boxes.get(root.id) as Box, viewSize));
  }, [look, layout, viewSize, root]);

  // Moving and zooming by hand, which never takes the map out of sight.
  const extent = useRef<{ map: Size; view: Size } | null>(null);
  useEffect(() => { extent.current = layout && viewSize.width ? { map: layout, view: viewSize } : null; }, [layout, viewSize]);
  const moveMap = useCallback((to: (from: Viewpoint) => Viewpoint) => {
    setLook((from) => {
      if (!from || !extent.current) return from;
      return keepInReach(to(from), extent.current.map, extent.current.view);
    });
  }, []);

  const bringIntoView = useCallback((id: string, always: boolean) => {
    const box = layout?.boxes.get(id);
    if (!box || !viewSize.width) return;
    setLook((from) => {
      if (!from) return from;
      const x = from.x + box.x * from.scale;
      const y = from.y + box.y * from.scale;
      const inside = x >= 0 && y >= 0 && x + box.width * from.scale <= viewSize.width && y + box.height * from.scale <= viewSize.height;
      if (inside && !always) return from;
      return {
        ...from,
        x: viewSize.width / 2 - (box.x + box.width / 2) * from.scale,
        y: viewSize.height / 2 - (box.y + box.height / 2) * from.scale,
      };
    });
  }, [layout, viewSize]);

  const rootRef = useRef(root);
  useEffect(() => { rootRef.current = root; }, [root]);
  const [handle] = useState<MindmapHandle>(() => ({
    showLine(line) {
      const path = pathToLine(rootRef.current, line);
      const target = path[path.length - 1];
      setFolded((prev) => {
        const inTheWay = path.slice(0, -1).filter((node) => prev.has(node.id));
        if (inTheWay.length === 0) return prev;
        const next = new Set(prev);
        inTheWay.forEach((node) => next.delete(node.id));
        return next;
      });
      setOpen(null);
      setPicked(target.id);
      setWanted(target.id);
      if (target.line) position?.set(target.line);
    },
    foldAll() {
      setOpen(null);
      setFolded(new Set(foldableIds(rootRef.current)));
      setWanted(rootRef.current.id);
    },
    unfoldAll() { setFolded(new Set()); },
  }));
  const onReadyRef = useRef(onReady);
  useEffect(() => {
    onReadyRef.current?.(handle);
    return () => onReadyRef.current?.(null);
  }, [handle]);

  const pick = useCallback((node: MindmapNode) => {
    setPicked(node.id);
    setOpen((shown) => (shown === node.id ? null : node.id));
    if (node.line) position?.set(node.line);
  }, [position]);

  const fold = useCallback((node: MindmapNode) => {
    setOpen(null);
    setFolded((prev) => {
      const next = new Set(prev);
      if (!next.delete(node.id)) next.add(node.id);
      return next;
    });
  }, []);

  // A heading that is folded or unfolded stays where it is on the screen: the
  // rest of the map moves around it.
  const lastLayout = useRef<{ layout: MindmapLayout; root: MindmapNode } | null>(null);
  const anchorId = useRef<string | null>(null);
  const foldInPlace = useCallback((node: MindmapNode) => {
    anchorId.current = node.id;
    fold(node);
  }, [fold]);
  useLayoutEffect(() => {
    if (!layout) return;
    const before = lastLayout.current;
    lastLayout.current = { layout, root };
    if (!before || before.layout === layout) return;
    // When the note changes it is the heading picked last that stays, or else the note's own box.
    const id = anchorId.current ?? (picked !== null && layout.boxes.has(picked) ? picked : root.id);
    anchorId.current = null;
    const from = before.layout.boxes.get(id);
    const to = layout.boxes.get(id);
    if (!from || !to || (from.x === to.x && from.y === to.y)) return;
    setLook((look) => look && { ...look, x: look.x + (from.x - to.x) * look.scale, y: look.y + (from.y - to.y) * look.scale });
  }, [layout, root, picked]);

  // After the one above: a heading that is asked for goes to the middle, wherever the map has moved to.
  useLayoutEffect(() => {
    if (wanted === null || !look || !layout?.boxes.has(wanted)) return;
    setWanted(null);
    bringIntoView(wanted, true);
  }, [wanted, look, layout, bringIntoView]);

  // The wheel zooms around the pointer, as on a canvas. React listens for it
  // in a way that cannot keep the page from scrolling too.
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const onWheel = (e: WheelEvent) => {
      if ((e.target as HTMLElement).closest(".mm-popup")) return;
      e.preventDefault();
      if (!e.deltaY) return;
      const rect = view.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const factor = Math.exp(-Math.max(-100, Math.min(100, e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY)) * 0.0015);
      moveMap((from) => zoomAt(from, from.scale * factor, x, y));
    };
    view.addEventListener("wheel", onWheel, { passive: false });
    return () => view.removeEventListener("wheel", onWheel);
  }, [moveMap]);

  const zoomBy = (factor: number) => moveMap((from) => zoomAt(from, from.scale * factor, viewSize.width / 2, viewSize.height / 2));

  // Moving the map by its background.
  const dragRef = useRef<{ id: number; x: number; y: number; from: Viewpoint; moved: boolean } | null>(null);
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.button !== 0 && e.button !== 1) || !look) return;
    if ((e.target as HTMLElement).closest("button, .mm-popup, .mm-tools")) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    e.currentTarget.focus({ preventScroll: true });
    dragRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY, from: look, moved: false };
    setMoving(true);
  };
  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== e.pointerId) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
    moveMap(() => ({ ...drag.from, x: drag.from.x + dx, y: drag.from.y + dy }));
  };
  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== e.pointerId) return;
    dragRef.current = null;
    setMoving(false);
    // A click beside the headings closes the pop-up; moving the map does not.
    if (!drag.moved) setOpen(null);
  };

  const openNode = findNode(root, open);
  const section = useMemo(() => (openNode ? sectionText(content, openNode) : ""), [content, openNode]);
  const openBox = openNode && layout?.boxes.get(openNode.id);
  let popup: React.CSSProperties | null = null;
  if (openBox && look) {
    // Beside the heading, and always inside the view.
    const width = Math.min(POPUP_WIDTH, viewSize.width - 24);
    const start = look.x + openBox.x * look.scale;
    const end = start + openBox.width * look.scale + 24;
    const x = end + width <= viewSize.width - 12 ? end : start - width - 12 >= 12 ? start - width - 12 : viewSize.width - width - 12;
    const top = Math.max(12, Math.min(look.y + openBox.y * look.scale, viewSize.height - Math.min(320, viewSize.height * 0.6)));
    popup = { left: Math.max(12, x), top, width, maxHeight: Math.max(120, viewSize.height - top - 12) };
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape" && open !== null) {
      e.stopPropagation();
      setOpen(null);
      viewRef.current?.focus({ preventScroll: true });
    }
  };

  return (
    <div
      ref={viewRef}
      className={`mm-view${moving ? " mm-moving" : ""}`}
      tabIndex={-1}
      style={look ? { backgroundPosition: `${look.x}px ${look.y}px`, backgroundSize: `${24 * Math.max(look.scale, 0.5)}px ${24 * Math.max(look.scale, 0.5)}px` } : undefined}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onKeyDown={handleKeyDown}
      // The map is moved by its own means: a heading reached with Tab must not scroll the view itself.
      onScroll={(e) => { if (e.target === e.currentTarget) e.currentTarget.scrollTo(0, 0); }}
      onFocus={(e) => {
        const node = (e.target as HTMLElement).closest<HTMLElement>("[data-mm-id]");
        if (node && (e.target as HTMLElement).matches(":focus-visible")) bringIntoView(node.dataset.mmId ?? "", false);
      }}
    >
      <div className="mm-world" style={look ? { transform: `translate(${look.x}px, ${look.y}px) scale(${look.scale})` } : { visibility: "hidden" }}>
        <MindmapTree nodes={nodes} layout={layout} folded={folded} picked={picked} onPick={pick} onFold={foldInPlace} onSizes={handleSizes} />
      </div>

      {root.children.length === 0 && (
        <div className="mm-hint">This note has no headings yet. A line that starts with # or ## is a heading, and each one gets a branch here.</div>
      )}

      {openNode && popup && (
        <div className="mm-popup" role="dialog" aria-label={openNode.text} style={popup}>
          <div className="mm-popup-head">
            <span className="mm-popup-title" dir="auto">{openNode.text}</span>
            <button type="button" className="mm-popup-open" onClick={() => onOpenLine(Math.max(1, openNode.line))}>Open in note</button>
            <button type="button" className="mm-popup-close" onClick={() => setOpen(null)} title="Close" aria-label="Close">
              <svg width="12" height="12" viewBox="0 0 16 16" fill="none">
                <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
            </button>
          </div>
          {section ? (
            <ReadOnlyView key={openNode.id} content={section} notePath={notePath} className="mm-popup-text" />
          ) : (
            <div className="mm-popup-empty">
              {openNode.level === 0
                ? "There is no text above the first heading."
                : openNode.children.length > 0
                  ? "There is no text between this heading and the next one."
                  : "There is no text under this heading."}
            </div>
          )}
        </div>
      )}

      <div className="mm-tools">
        <button type="button" onClick={() => zoomBy(1 / ZOOM_STEP)} title="Zoom out" aria-label="Zoom out">−</button>
        <button type="button" className="mm-percent" onClick={() => zoomBy(1 / (look?.scale ?? 1))} title="Back to 100%">
          {Math.round((look?.scale ?? 1) * 100)}%
        </button>
        <button type="button" onClick={() => zoomBy(ZOOM_STEP)} title="Zoom in" aria-label="Zoom in">+</button>
        <span className="mm-tools-line" />
        <button type="button" onClick={() => { if (layout) setLook(fitMap(layout, viewSize)); }} title="Show the whole map">Fit</button>
      </div>
    </div>
  );
}
