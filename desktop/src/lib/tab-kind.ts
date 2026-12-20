import { isImageFile } from "./attachment-utils";
import { isBaseFile } from "./bases-data";
import { isDrawingFile } from "./drawing-utils";
import { playerKind } from "./media-files";
import { modelFormat } from "./model-files";
import { isPdfFile } from "./pdf-annotation";

/** A file that opens in a view of its own instead of as text. */
export type TabKind = "canvas" | "drawing" | "pdf" | "image" | "media" | "model" | "base";

/**
 * The view a file opens in, or undefined for one that opens as text: a note,
 * a board or another text file. Only those can be shown to the side, since
 * the split pane holds text, and only those are saved by the app's own Save:
 * every other view reads and writes its file itself.
 */
export function tabKindOf(filePath: string): TabKind | undefined {
  if (isDrawingFile(filePath)) return "drawing";
  if (filePath.endsWith(".canvas")) return "canvas";
  if (isPdfFile(filePath)) return "pdf";
  if (isImageFile(filePath)) return "image";
  if (playerKind(filePath)) return "media";
  if (modelFormat(filePath)) return "model";
  if (isBaseFile(filePath)) return "base";
  return undefined;
}
