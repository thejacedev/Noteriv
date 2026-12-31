/**
 * PDF Export — converts markdown to styled HTML and triggers the browser print dialog.
 */

import { markdownToHTML, mediaForPrint, wikiLinksForExport } from "./markdown-to-html";
import { withoutProperties } from "./properties";
import { noteDirection } from "./text-direction";
import { printFonts, type FontSettings } from "./font-stacks";
import { noteFontList, noteFonts } from "./note-font";
import { fontsForPage } from "./vault-fonts";

/**
 * Print stylesheet for PDF export.
 * Uses serif fonts, proper margins, and page breaks before h1.
 */
const PRINT_STYLES = `
  @page {
    margin: 2cm;
    size: A4;
  }

  * {
    margin: 0;
    padding: 0;
    box-sizing: border-box;
  }

  body {
    font-family: "Georgia", "Times New Roman", "Palatino Linotype", serif;
    font-size: 12pt;
    line-height: 1.7;
    color: #1a1a1a;
    background: #fff;
    max-width: 100%;
    padding: 0;
  }

  h1 {
    font-size: 24pt;
    font-weight: 700;
    margin: 1.5em 0 0.5em;
    color: #111;
    border-bottom: 1px solid #ccc;
    padding-bottom: 0.3em;
    page-break-before: always;
  }

  h1:first-child {
    page-break-before: avoid;
  }

  h2 {
    font-size: 18pt;
    font-weight: 600;
    margin: 1.2em 0 0.4em;
    color: #222;
  }

  h3 {
    font-size: 14pt;
    font-weight: 600;
    margin: 1em 0 0.3em;
    color: #333;
  }

  h4, h5, h6 {
    font-size: 12pt;
    font-weight: 600;
    margin: 0.8em 0 0.3em;
    color: #444;
  }

  p {
    margin: 0.6em 0;
  }

  a {
    color: #2563eb;
    text-decoration: underline;
  }

  code {
    font-family: "Courier New", Courier, monospace;
    font-size: 0.9em;
    background: #f3f4f6;
    padding: 0.15em 0.35em;
    border-radius: 3px;
  }

  pre {
    background: #f3f4f6;
    border: 1px solid #e5e7eb;
    border-radius: 6px;
    padding: 0.8em 1em;
    overflow-x: auto;
    margin: 1em 0;
    page-break-inside: avoid;
  }

  pre code {
    background: none;
    padding: 0;
    font-size: 0.85em;
    line-height: 1.5;
  }

  /* Code runs left to right in every note. */
  pre, code, kbd {
    direction: ltr;
    unicode-bidi: isolate;
  }

  pre {
    text-align: left;
  }

  blockquote {
    border-inline-start: 3px solid #9ca3af;
    padding: 0.4em 1em;
    margin: 1em 0;
    color: #4b5563;
    font-style: italic;
    page-break-inside: avoid;
  }

  ul, ol {
    padding-inline-start: 1.5em;
    margin: 0.6em 0;
  }

  li {
    margin: 0.2em 0;
  }

  li > ul, li > ol {
    margin: 0.2em 0 0;
  }

  li > h1, li > h2, li > h3, li > h4, li > h5, li > h6 {
    margin: 0;
  }

  hr {
    border: none;
    border-top: 1px solid #d1d5db;
    margin: 1.5em 0;
  }

  table {
    width: 100%;
    border-collapse: collapse;
    margin: 1em 0;
    page-break-inside: avoid;
  }

  th, td {
    border: 1px solid #d1d5db;
    padding: 0.4em 0.6em;
    text-align: start;
  }

  th {
    background: #f3f4f6;
    font-weight: 600;
  }

  img {
    max-width: 100%;
    page-break-inside: avoid;
  }

  input[type="checkbox"] {
    margin-inline-end: 0.4em;
  }

  del {
    text-decoration: line-through;
    color: #9ca3af;
  }

  /* Paper cannot be clicked: a spoiler is printed as text, on gray. */
  .md-spoiler {
    background: #e5e7eb;
    padding: 0.05em 0.15em;
    border-radius: 2px;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }

  /* The highlight colors of the app on white paper. */
  mark {
    background: #f6e6b3;
    color: inherit;
    padding: 0.05em 0.15em;
    border-radius: 2px;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  mark.md-highlight-red { background: #f8c1c8; }
  mark.md-highlight-orange { background: #f9d6b3; }
  mark.md-highlight-green { background: #b5eaca; }
  mark.md-highlight-blue { background: #b5d3f5; }
  mark.md-highlight-purple { background: #d7cbfa; }
  mark.md-highlight-brown { background: #e5d4c9; }
  mark.md-highlight-black { background: #c4c7cc; }
  /* White on white paper: the outline is what shows. */
  mark.md-highlight-white { background: #ffffff; border: 0.5pt solid #9ca3af; }

  .pdf-title {
    font-size: 28pt;
    font-weight: 700;
    margin-bottom: 0.5em;
    color: #111;
    border-bottom: 2px solid #111;
    padding-bottom: 0.3em;
    page-break-before: avoid;
  }
`;

/**
 * Export markdown content as a PDF via the browser's print dialog.
 * Creates a hidden iframe with styled HTML content and triggers printing.
 *
 * @param content - Markdown content to export
 * @param title - Title for the document (displayed at the top)
 * @param settings - The fonts chosen in the settings, for what the page's own fonts lack
 */
export async function exportToPDF(
  content: string,
  title: string,
  settings: FontSettings
): Promise<void> {
  const htmlContent = mediaForPrint(wikiLinksForExport(markdownToHTML(withoutProperties(content))));

  // In the note's own font when it names one (issue 191), then in the PDF's,
  // then in the fonts from the settings for the letters these do not have.
  const rest = printFonts(settings);
  const font = noteFontList(content, '"Courier New", Courier, monospace');
  const fontStyle = `
  body { font-family: ${font ? `${font}, ` : ""}"Georgia", "Times New Roman", "Palatino Linotype", ${rest.text}; }
  code { font-family: "Courier New", Courier, ${rest.code}; }`;
  const fonts = await fontsForPage([...noteFonts(content), ...rest.names]);

  const displayTitle = title.replace(/\.(md|markdown)$/i, "");

  const fullHTML = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>${escapeHtml(displayTitle)}</title>
  <style>${PRINT_STYLES}${fontStyle}</style>
</head>
<body${noteDirection(content) === "rtl" ? ' dir="rtl"' : ""}>
  <div class="pdf-title">${escapeHtml(displayTitle)}</div>
  ${htmlContent}
</body>
</html>
  `.trim();

  // Create a hidden iframe, write the HTML, and trigger print
  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.top = "-10000px";
  iframe.style.left = "-10000px";
  iframe.style.width = "210mm";
  iframe.style.height = "297mm";
  iframe.style.border = "none";
  document.body.appendChild(iframe);

  // The page is another one, with fonts of its own. They are read before it is
  // written, so that nothing is printed while one of them is still on its way.
  const Face = (iframe.contentWindow as (Window & typeof globalThis) | null)?.FontFace;
  const faces = Face
    ? await Promise.all(
        fonts.map(({ family, bytes, descriptors }) =>
          new Face(family, bytes, descriptors).load().catch((error) => {
            console.warn(`[fonts] ${family}:`, error);
            return null;
          })
        )
      )
    : [];

  return new Promise<void>((resolve) => {
    const iframeDoc = iframe.contentDocument || iframe.contentWindow?.document;
    if (!iframeDoc) {
      document.body.removeChild(iframe);
      resolve();
      return;
    }

    iframeDoc.open();
    iframeDoc.write(fullHTML);
    iframeDoc.close();
    for (const face of faces) if (face) iframeDoc.fonts.add(face);

    // Wait for content to render before printing
    iframe.onload = () => {
      setTimeout(() => {
        iframe.contentWindow?.print();
        // Clean up after a delay to let print dialog close
        setTimeout(() => {
          document.body.removeChild(iframe);
          resolve();
        }, 1000);
      }, 250);
    };

    // Fallback: if onload doesn't fire (inline content), trigger manually
    setTimeout(() => {
      try {
        iframe.contentWindow?.print();
      } catch {
        // Ignore if already printing
      }
      setTimeout(() => {
        if (iframe.parentNode) {
          document.body.removeChild(iframe);
        }
        resolve();
      }, 1000);
    }, 500);
  });
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
