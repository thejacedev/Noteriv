/**
 * The data of a picture that is stored in the note (issue 169), shown in the
 * editor as its size: `![alt](data:image/png;base64,` 24 KB `)`. Written out
 * it is one word that fills screen after screen, and the alt text beside it
 * could not be found any more. The note itself keeps the data: it is copied,
 * saved and deleted along with the text around it.
 */

import { StateField, type Extension, type Range, type Text } from "@codemirror/state";
import { Decoration, EditorView, WidgetType, type DecorationSet } from "@codemirror/view";
import { formatFileSize } from "./attachment-utils";
import { imageDataBytes, imageDataIn } from "./embedded-images";

class DataSize extends WidgetType {
  constructor(readonly size: string) {
    super();
  }
  eq(other: DataSize) {
    return other.size === this.size;
  }
  toDOM() {
    const label = document.createElement("span");
    label.className = "cm-image-data";
    label.textContent = this.size;
    label.title = "The image itself, stored in the note as Base64";
    return label;
  }
  ignoreEvent() {
    return false;
  }
}

function hiddenData(doc: Text): DecorationSet {
  const found: Range<Decoration>[] = [];
  let start = 0;
  for (const line of doc.iterLines()) {
    for (const { from, to } of imageDataIn(line)) {
      const size = formatFileSize(imageDataBytes(to - from));
      found.push(Decoration.replace({ widget: new DataSize(size) }).range(start + from, start + to));
    }
    start += line.length + 1;
  }
  return Decoration.set(found);
}

const imageData = StateField.define<DecorationSet>({
  create: (state) => hiddenData(state.doc),
  update: (value, tr) => (tr.docChanged ? hiddenData(tr.state.doc) : value),
  provide: (field) => [
    EditorView.decorations.from(field),
    // The cursor steps over the data, not through it.
    EditorView.atomicRanges.of((view) => view.state.field(field)),
  ],
});

export function foldedImageData(): Extension {
  return [
    imageData,
    EditorView.baseTheme({
      ".cm-image-data": {
        padding: "0 6px",
        borderRadius: "4px",
        background: "var(--bg-tertiary)",
        color: "var(--text-muted)",
        fontSize: "0.85em",
        whiteSpace: "nowrap",
        cursor: "default",
      },
    }),
  ];
}
