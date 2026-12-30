// Writes src/app/two-color.generated.css: the app's own styles again, in two colors.
//
// A theme that uses only two colors (E-Ink Light and E-Ink Dark, issue 175) must
// not show a third one. The app draws most of its hovers, borders, badges and
// disabled buttons with see-through colors, and black at 10 % is a gray. There are
// about 1,300 such lines, so they are not repeated by hand: this script reads every
// style file and the note styles that live in code, and writes each rule once more,
// for `html[data-two-color]` only, with its colors turned into one of the two.
//
//   see-through background   -> none
//   line                     -> solid
//   chosen, active, checked  -> filled, with the colors swapped inside
//   under the pointer        -> outlined
//   cannot be used           -> dashed outline instead of faded
//   shadow, blur             -> none
//
// What the rules cannot know is in src/app/two-color.css, by hand.
//
// Run it after changing any style:  node scripts/two-color-css.mjs
// A test (two-color-css.test.ts) fails while the file is out of date.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const postcss = require('postcss');
const ts = require('typescript');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const OUTPUT = path.join(root, 'src', 'app', 'two-color.generated.css');

/** CodeMirror themes written in code: the file, and nothing else to keep up to date. */
const THEME_CODE = [
  'src/components/markdown/theme.ts',
  'src/components/markdown/tags.ts',
  'src/components/SourceEditor.tsx',
  'src/components/ReadOnlyView.tsx',
  'src/lib/block-drag.ts',
  'src/lib/direction-setting.ts',
  'src/lib/editor-extensions.ts',
  'src/lib/focus-mode.ts',
  'src/lib/image-data-fold.ts',
  'src/lib/vim-mode.ts',
];

const ON = 'html[data-two-color]';
const PAPER = 'var(--bg-primary)';
const INK = 'var(--text-primary)';

const COLOR = /^(?:#[0-9a-f]{3,8}|(?:rgba?|hsla?|color-mix|var)\(.*\)|white|black|red|green|blue|orange|yellow|gr[ae]y|purple)$/i;
const NO_COLOR = /^(?:none|transparent|inherit|initial|unset|revert|currentcolor|0)$/i;

/** Splits at the top level: `1px solid rgb(0, 0, 0)` has three parts. */
function split(value, separator) {
  const parts = [];
  let depth = 0;
  let part = '';
  for (const char of value) {
    if (char === '(') depth++;
    if (char === ')') depth--;
    if (depth === 0 && separator.test(char)) {
      if (part) parts.push(part);
      part = '';
    } else {
      part += char;
    }
  }
  if (part) parts.push(part);
  return parts.map((p) => p.trim()).filter(Boolean);
}

/** What a color is once there are only two: paper, ink, or a tint, which is neither. */
function kind(color) {
  const c = color.trim().toLowerCase();
  if (NO_COLOR.test(c)) return 'none';
  const name = /^var\(\s*--([\w-]+)/.exec(c)?.[1];
  if (name) return /^bg-/.test(name) ? 'paper' : 'ink';
  if (c.startsWith('color-mix')) {
    if (/transparent/.test(c)) return 'tint';
    return /--bg-/.test(c) ? 'paper' : 'ink';
  }
  const alpha = /^(?:rgba|hsla|rgb|hsl)\(.*[,/]\s*([\d.]+)(%?)\s*\)$/.exec(c);
  if (alpha && (c.match(/,/g)?.length === 3 || c.includes('/'))) {
    return Number(alpha[1]) / (alpha[2] ? 100 : 1) < 0.85 ? 'tint' : 'fixed';
  }
  if (/^#(?:[0-9a-f]{4}|[0-9a-f]{8})$/.test(c)) return 'tint';
  return 'fixed';
}

const last = (selector) => split(selector.replace(/\s*[>+~]\s*/g, ' '), /\s/).at(-1) ?? '';
const CHOSEN = /(?:\.|-)(?:is-)?(?:active|selected|current|checked|pressed|chosen|on)(?![\w-])|\[aria-(?:selected|checked|pressed|current)/;
const OFF = /:disabled|\[disabled|[.-]disabled(?![\w-])/;
const POINTED = /:hover|:focus|:active|[.-](?:hover|focused|drag-?over|drop-target|over)(?![\w-])/;

function state(selector) {
  const target = last(selector).replace(/:not\([^)]*\)/g, '').replace(/:has\([^)]*\)/g, '');
  if (OFF.test(target)) return 'off';
  // CodeMirror's active line is the one with the cursor, not a choice.
  if (CHOSEN.test(target.replace(/\.cm-activeLine\w*/g, ''))) return 'chosen';
  if (POINTED.test(target)) return 'pointed';
  return 'plain';
}

const isOverlay = (selector) => /overlay|backdrop|scrim/.test(last(selector));
const thin = (rule) => ['height', 'width', 'min-height', 'min-width'].some((name) => {
  const px = /^([\d.]+)px$/.exec(rule.get(name)?.value ?? '');
  return px && Number(px[1]) > 0 && Number(px[1]) <= 3;
});

/** The new declarations of one rule for one selector. */
function convert(selector, rule) {
  const out = new Map();
  const set = (name, value, important) => out.set(name, { value, important });
  const is = state(selector);
  const background = rule.get('background') ?? rule.get('background-color');
  const fill = background && !/url\(/.test(background.value)
    ? split(background.value, /\s/).map(kind).find((k) => k !== 'none') ?? 'none'
    : undefined;
  let filled = fill === 'ink' && !thin(rule);

  for (const [name, { value, important }] of rule) {
    if (name === 'background' || name === 'background-color') {
      if (/url\(/.test(value)) continue;
      let to;
      if (/gradient\(/.test(value)) to = thin(rule) ? INK : 'transparent';
      else if (fill === 'none') to = value;
      else if (thin(rule)) to = INK;
      else if (fill === 'ink') to = INK;
      else if (fill === 'tint') to = 'transparent';
      // The knob of a switch: the other color than the switch, which is filled when it is on.
      else to = /-(?:thumb|knob)$/.test(last(selector)) ? INK : PAPER;
      // Only the color: a picture from another rule, the arrow of a list, stays.
      set('background-color', to === 'none' ? 'transparent' : to, important);
      if (/gradient\(/.test(value)) set('background-image', 'none', important);
    } else if (name === 'background-image') {
      if (/gradient\(/.test(value)) set(name, 'none', important);
    } else if (name === 'color') {
      const k = kind(value);
      if (k === 'none') set(name, value, important);
      else if (k === 'paper') set(name, PAPER, important);
      else set(name, k === 'fixed' && filled ? PAPER : INK, important);
    } else if (/^border(?:-(?:top|right|bottom|left|inline|block)(?:-(?:start|end))?)?(?:-color)?$/.test(name) || name === 'outline' || name === 'outline-color') {
      const parts = split(value, /\s/).map((p) => (COLOR.test(p) && kind(p) !== 'none' ? INK : p));
      set(name, parts.join(' '), important);
    } else if (name === 'text-decoration-color' || name === 'stroke' || name === 'fill') {
      const k = kind(value);
      if (k !== 'none') set(name, k === 'paper' ? PAPER : k === 'tint' && name === 'fill' ? 'none' : INK, important);
    } else if (name === 'opacity') {
      const amount = Number(value);
      set(name, amount === 0 || amount === 1 ? value : '1', important);
    } else if (name === 'filter') {
      if (value !== 'none') set(name, 'none', important);
    }
  }

  const shadow = rule.get('box-shadow')?.value;
  const ring = shadow && /(?:^|,\s*)(?:inset\s+)?0 0 0 [\d.]+px/.test(shadow.replace(/\s+/g, ' '));
  const outlined = [...rule.keys()].some((name) => /^(?:border|outline)/.test(name));

  if (is === 'chosen') {
    const onlyColor = !background && rule.has('color') && !outlined && !shadow;
    if ((background && fill !== undefined && fill !== 'none') || onlyColor) {
      set('background-color', 'var(--two-ink)', background?.important);
      set('color', 'var(--two-paper)', rule.get('color')?.important);
      out.set('swap', true);
    } else if (ring) {
      set('outline', `2px solid ${INK}`);
      set('outline-offset', '1px');
    }
  } else if (is === 'pointed') {
    if (background && fill !== 'none' && fill !== 'ink' && fill !== undefined) {
      set('outline', `1px solid ${INK}`);
      set('outline-offset', '-1px');
    } else if (ring) {
      set('outline', `2px solid ${INK}`);
      set('outline-offset', '-1px');
    }
  } else if (is === 'off') {
    if (rule.has('opacity') || rule.has('color')) {
      // Not filled either: a filled button is one that can be pressed.
      set('color', INK, rule.get('color')?.important);
      set('background-color', PAPER);
      set('outline', `1px dashed ${INK}`);
      set('outline-offset', '-1px');
    }
  } else if (shadow && shadow !== 'none' && fill === 'paper' && !outlined) {
    // It floated on its shadow: without one it needs an edge.
    set('outline', `1px solid ${INK}`);
  }
  if (isOverlay(selector) && background && fill !== 'paper') set('background-color', 'transparent', background.important);
  return out;
}

function prefixed(selector) {
  const s = selector.replace(/\s+/g, ' ').trim();
  const own = /^(?:html|:root)(?![\w-])/.exec(s);
  return own ? ON + s.slice(own[0].length) : `${ON} ${s}`;
}

/** Style files, in the order the app names them: globals.css first. */
function styleFiles() {
  const styles = path.join(root, 'src', 'styles');
  return [
    path.join(root, 'src', 'app', 'globals.css'),
    ...readdirSync(styles).filter((f) => f.endsWith('.css')).sort().map((f) => path.join(styles, f)),
  ];
}

/** The rules of the `EditorView.theme({...})` and `baseTheme({...})` calls in a file. */
function* codeRules(file) {
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const found = [];
  const visit = (node) => {
    if (ts.isCallExpression(node) && /^EditorView\.(?:base)?[tT]heme$/.test(node.expression.getText(source)) && node.arguments[0] && ts.isObjectLiteralExpression(node.arguments[0])) {
      for (const property of node.arguments[0].properties) {
        // A name put together at run time cannot be read here: two-color.css has those.
        if (!ts.isPropertyAssignment(property) || property.name.text === undefined || !ts.isObjectLiteralExpression(property.initializer)) continue;
        const declarations = new Map();
        for (const d of property.initializer.properties) {
          if (!ts.isPropertyAssignment(d) || d.name.text === undefined) continue;
          const text = ts.isAsExpression(d.initializer) ? d.initializer.expression : d.initializer;
          if (!ts.isStringLiteralLike(text)) continue;
          const name = d.name.text.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
          declarations.set(name, { value: text.text.replace(/\s*!important$/, ''), important: /!important$/.test(text.text) });
        }
        found.push({ selectors: split(property.name.text, /,/), declarations });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  for (const { selectors, declarations } of found) {
    yield {
      // CodeMirror puts the class of the editor in front, or where the & is.
      selectors: selectors.map((s) => (s.includes('&') ? s.replace('&', '.cm-editor') : `.cm-editor ${s}`)),
      declarations,
    };
  }
}

function* cssRules(file) {
  const rules = [];
  postcss.parse(readFileSync(file, 'utf8')).walkRules((rule) => {
    const around = [];
    for (let node = rule.parent; node && node.type !== 'root'; node = node.parent) {
      if (node.type !== 'atrule') continue;
      if (/keyframes$/.test(node.name) || /print/.test(node.params)) return;
      around.unshift(`@${node.name} ${node.params}`);
    }
    const declarations = new Map();
    rule.each((d) => {
      if (d.type === 'decl') declarations.set(d.prop, { value: d.value.replace(/\s+/g, ' '), important: d.important });
    });
    rules.push({ selectors: rule.selectors, declarations, around: around.join(' { ') });
  });
  yield* rules;
}

export function twoColorCss() {
  const blocks = [];
  const swapped = new Set();
  const add = (around, selector, body) => {
    const before = blocks.at(-1);
    if (before && before.around === around && before.body === body) {
      if (!before.selectors.includes(selector)) before.selectors.push(selector);
    } else {
      blocks.push({ around, selectors: [selector], body });
    }
  };

  const read = function* () {
    for (const file of styleFiles()) yield* cssRules(file);
    for (const file of THEME_CODE) yield* codeRules(path.join(root, file));
  };
  for (const { selectors, declarations, around = '' } of read()) {
    for (const selector of selectors) {
      const out = convert(selector, declarations);
      if (out.delete('swap')) swapped.add(prefixed(selector));
      if (out.size === 0) continue;
      const body = [...out].map(([name, { value, important }]) => `${name}: ${value}${important ? ' !important' : ''};`).join(' ');
      add(around, prefixed(selector), body);
    }
  }

  // Many rules are in globals.css and again in a file of their own: the later one is enough.
  const seen = new Set();
  const kept = [];
  for (const block of blocks.reverse()) {
    const selectors = block.selectors.filter((s) => {
      const key = `${block.around}|${s}|${block.body}`;
      return !seen.has(key) && seen.add(key);
    });
    if (selectors.length > 0) kept.unshift({ ...block, selectors });
  }

  const colors = readFileSync(path.join(root, 'src', 'lib', 'theme-utils.ts'), 'utf8');
  const inks = [...colors.matchAll(/setProperty\("--([\w-]+)"/g)].map((m) => m[1]).filter((name) => !name.startsWith('two-'));
  const swap = inks.map((name) => `${kind(`var(--${name})`) === 'paper' ? `--${name}: var(--two-ink)` : `--${name}: var(--two-paper)`};`).join(' ');

  let css = '/* Generated by scripts/two-color-css.mjs from the app\'s own styles. Do not edit by hand: two-color.css is for that. */\n\n';
  css += `/* Filled: everything inside has the two colors the other way round. */\n${[...swapped].join(',\n')} { ${swap} }\n\n`;
  for (const { around, selectors, body } of kept) {
    const rule = `${selectors.join(',\n')} { ${body} }`;
    css += around ? `${around} { ${rule} }${' }'.repeat(around.split(' { ').length - 1)}\n` : `${rule}\n`;
  }
  return css;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const css = twoColorCss();
  writeFileSync(OUTPUT, css);
  console.log(`src/app/two-color.generated.css: ${postcss.parse(css).nodes.length} rules, ${Math.round(css.length / 1024)} KB`);
}
