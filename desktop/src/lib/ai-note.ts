/**
 * An AI answer saved as a note (issue 139): its name and its text.
 *
 * The chat draws nothing an answer names, so an answer cannot carry a note's
 * text away in the address of a picture (see `answerHtml`). A note does load
 * its pictures, so an answer is made safe before it becomes one: what would
 * be fetched from somewhere becomes a link, or is shown as it is written.
 * Pictures that lie in the vault stay, as a note that was rewritten has them.
 */

/** A name for the note: the heading the answer begins with, else what was asked. */
export function answerTitle(answer: string, question: { text: string; note?: string } | undefined): string {
  const first = answer.trimStart().split("\n", 1)[0];
  const heading = first.match(/^#{1,6}\s+(.+?)\s*#*\s*$/)?.[1]
    // Without the marks: a file name shows them as they are.
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*`~=]|\b_|_\b/g, "")
    .trim();
  if (heading) return heading;
  const asked = question?.text.trim().split("\n", 1)[0].trim().replace(/[.?!:]+$/, "") ?? "";
  if (!asked) return "AI answer";
  const short = asked.length > 80 ? asked.slice(0, 80).replace(/\s+\S*$/, "") : asked;
  return question?.note ? `${short} (${question.note})` : short;
}

/** Whether an address is a plain name or path, relative to the note, and so in the vault. */
function isVaultAddress(url: string): boolean {
  let decoded = url;
  try {
    decoded = decodeURIComponent(url);
  } catch {}
  return [url, decoded].every((u) => /^(?![\s<]*[\\/])[^:\u0000-\u001f]*$/.test(u) && !/[\\/]{2}/.test(u));
}

/** Raw HTML that says nothing but how text looks. As long as it has no attributes, it loads nothing. */
const PLAIN_TAG = /^<\/?(?:br|hr|kbd|sub|sup|mark|small|u|b|i|em|strong|del|ins|s|q|cite|abbr|dfn|var|samp|time)\s*\/?>/i;
/** An address between angle brackets, which is a link and not a tag. */
const ADDRESS = /^<(?:(?:https?:\/\/|mailto:)[^\s<>"']+|[\w.+-]+@[\w.-]+)>/i;
/** A link's or picture's address between them, as one with a space in it is written. Nothing with attributes. */
const DESTINATION = /^<[^<>="'&]*>/;
/** What an address on another computer cannot be written without. */
const ELSEWHERE = /https?\s*:|\/\/|\\\\|&|\t|url\s*\(/i;
/** The same in a diagram, where `&` and tabs are common, and a picture has a word of its own. */
const ELSEWHERE_IN_DIAGRAM = /https?\s*:|\/\/|\\\\|url\s*\(|\bimg\b|#\w+;/i;

/**
 * Raw HTML on a line, as text: with a space after its `<` it is no tag to
 * anything that reads it, and a formula or a piece of code still says the
 * same. In inline code it stays as it is, unless its line could load something.
 */
function withoutHtml(line: string): string {
  const elsewhere = ELSEWHERE.test(line);
  const code = Array.from(line.matchAll(/(?<!`)`([^`]+)`(?!`)/g), (m) => [m.index, m.index + m[0].length]);
  return line.replace(/<(?=[a-z!/?])/gi, (mark, at: number) => {
    const rest = line.slice(at);
    if (PLAIN_TAG.test(rest) || ADDRESS.test(rest)) return mark;
    if (line.slice(0, at).endsWith("](") && DESTINATION.test(rest)) return mark;
    if (!elsewhere && code.some(([from, to]) => at > from && at < to)) return mark;
    return "< ";
  });
}

/** How often one picture can be written in another before none in that text is left a picture. */
const ROUNDS = 20;

/**
 * Pictures and players that are not in the vault, as links to them. Runs over
 * whole text: one can go on over a line's end. What is left of a picture can
 * be a picture with what stood before it, so this is done until none is left.
 */
function withoutPictures(text: string): string {
  for (let round = 0; round < ROUNDS; round++) {
    const next = withoutOutermostPictures(text);
    if (next === text) return text;
    text = next;
  }
  return text.replace(/!+(?=\[)/g, "");
}

function withoutOutermostPictures(text: string): string {
  return text
    // A picture that is a link itself leaves that link, with the picture's words.
    .replace(/\[!\[([^\]]*)\]\(((?:[^()]|\([^()]*\))*)\)\]\(((?:[^()]|\([^()]*\))*)\)/g, (all, alt: string, url: string, to: string) =>
      isVaultAddress(url) ? all : `[${alt.replace(/\|\d+(?:x\d+)?$/, "").trim() || to.trim()}](${to})`
    )
    .replace(/!\[([^\]]*)\]\(((?:[^()]|\([^()]*\))*)\)/g, (all, alt: string, url: string) => {
      if (isVaultAddress(url)) return all;
      return `[${alt.replace(/\|\d+(?:x\d+)?$/, "").trim() || url.trim()}](${url})`;
    })
    // What is left opens one all the same where a pattern is looser than the one above.
    .replace(/!(?=\[(?!\[)[^\]]*\](?:\([^)]*(?::|[\\/]{2})|\[))/g, "");
}

/** An answer's text as it goes into a note. */
export function answerAsNote(answer: string): string {
  const lines = answer.replace(/\r\n?/g, "\n").split("\n");
  // Code as the editor sees it: from one line that begins with ``` to the next.
  const fences = lines.flatMap((line, i) => (line.trimStart().startsWith("```") ? [i] : []));
  if (fences.length % 2 === 1) {
    // The answer was stopped, or came to its end, inside code: that code ends here.
    while (lines[lines.length - 1].trim() === "") lines.pop();
    lines.push(lines[fences[fences.length - 1]].match(/^\s*`{3,}/)![0]);
    fences.push(lines.length - 1);
  }
  // A page and a PDF take only fences at the start of a line, and end one at
  // a mark as long as the first. Where they and the editor would not agree,
  // a picture is not in code. Neither is it when a comment could hide a fence.
  let agreed = !answer.includes("%%");
  const out: string[] = [];
  let open: string[] = [];
  const flush = () => {
    if (open.length > 0) out.push(withoutPictures(open.map(withoutHtml).join("\n")));
    open = [];
  };

  let at = 0;
  for (let f = 0; f + 1 < fences.length; f += 2) {
    const [from, to] = [fences[f], fences[f + 1]];
    open.push(...lines.slice(at, from));
    at = to + 1;
    const block = lines.slice(from, to + 1);
    // A diagram with a picture or a link in it is kept as text.
    if (/^\s*```\s*mermaid\s*$/i.test(block[0]) && ELSEWHERE_IN_DIAGRAM.test(block.join("\n"))) {
      block[0] = block[0].replace(/mermaid/i, "text");
    }
    const mark = lines[from].match(/^`{3,}/)?.[0];
    const both = mark ? lines[to].startsWith(mark) : /^\s/.test(lines[to]);
    if (!both) agreed = false;
    if (agreed && mark) {
      flush();
      out.push(block.join("\n"));
    } else {
      flush();
      out.push(withoutPictures(block.join("\n")));
    }
  }
  open.push(...lines.slice(at));
  flush();
  return `${out.join("\n").trimEnd()}\n`;
}
