/**
 * Makes an editor follow the "Tab size" setting.
 *
 * Tab indents by that many spaces, Shift+Tab takes them away again, and a
 * tab character in a note counts as that many columns.
 */

import { Compartment, EditorState, type Extension } from "@codemirror/state";
import { indentUnit } from "@codemirror/language";
import { ViewPlugin } from "@codemirror/view";
import { currentTabSize, onTabSizeChange } from "./tab-size";

/** What an editor is given for one tab size. */
export function indentExtension(size: number): Extension {
  return [indentUnit.of(" ".repeat(size)), EditorState.tabSize.of(size)];
}

/** Goes into an editor's setup. The editor then indents by the setting, and again by the new one when it changes. */
export function tabSizeSetting(): Extension {
  const compartment = new Compartment();
  const follow = ViewPlugin.define((view) => {
    const apply = () => {
      const size = currentTabSize();
      if (view.state.tabSize !== size) view.dispatch({ effects: compartment.reconfigure(indentExtension(size)) });
    };
    const stop = onTabSizeChange(apply);
    return { destroy: stop };
  });
  return [compartment.of(indentExtension(currentTabSize())), follow];
}
