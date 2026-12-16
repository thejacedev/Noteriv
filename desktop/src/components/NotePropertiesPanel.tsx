"use client";

import PropertiesEditor from "@/components/PropertiesEditor";
import type { PropertyType } from "@/lib/properties";
import "../styles/frontmatter.css";

interface NotePropertiesPanelProps {
  /** The open note, or a line that says why there are no properties to show. */
  note: { filePath: string; content: string } | { notice: string };
  onChange: (next: string) => void;
  types: Record<string, PropertyType>;
  onTypeChange: (name: string, type: PropertyType) => void;
  vaultPath: string | null;
  /** Counts up each time the Add Property command runs. */
  addRequest: number;
  onClose: () => void;
}

/**
 * The open note's properties beside it, in a side panel (issue 66). While it
 * is open the properties are edited here and not above the note.
 */
export default function NotePropertiesPanel({
  note,
  onChange,
  types,
  onTypeChange,
  vaultPath,
  addRequest,
  onClose,
}: NotePropertiesPanelProps) {
  return (
    <div className="bl-panel np-panel">
      <div className="bl-header">
        <span className="bl-title">Note properties</span>
        <div className="bl-header-right">
          <button onClick={onClose} className="bl-close" title="Close">
            <svg width="12" height="12" viewBox="0 0 12 12">
              <path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
            </svg>
          </button>
        </div>
      </div>
      <div className="np-body">
        {"notice" in note ? (
          <div className="bl-empty">{note.notice}</div>
        ) : (
          // Each note gets an editor of its own, so a half-typed name does not follow to the next note.
          <PropertiesEditor
            key={note.filePath}
            content={note.content}
            onChange={onChange}
            types={types}
            onTypeChange={onTypeChange}
            vaultPath={vaultPath}
            collapsed={false}
            onToggleCollapse={() => {}}
            addRequest={addRequest}
            onDismiss={() => {}}
            inPanel
          />
        )}
      </div>
    </div>
  );
}
