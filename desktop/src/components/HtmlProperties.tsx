"use client";

import { useMemo } from "react";
import { readHtmlHead, shownValue } from "@/lib/html-head";
import "../styles/frontmatter.css";

/** An HTML file's `<meta name="…" content="…">` tags as its properties, for reading (issue 129). */
export default function HtmlProperties({ html }: { html: string }) {
  const properties = useMemo(() => readHtmlHead(html).properties, [html]);
  if (properties.length === 0) {
    return <div className="bl-empty">This page has no meta tags with a name.</div>;
  }
  return (
    <div className="fm-editor fm-editor-panel">
      {properties.map(({ name, value }, i) => {
        const { type, text } = shownValue(value);
        return (
          <div className="fm-property" key={`${i}:${name}`}>
            <span className="fm-type-btn fm-read-type">{type === "date" ? "D" : type === "datetime" ? "DT" : "T"}</span>
            <span className="fm-read-key" title={name}>{name}</span>
            <span className="fm-read-value" title={value}>{text}</span>
          </div>
        );
      })}
      <div className="fm-read-hint">Read from the page&apos;s meta tags. Change them in Source.</div>
    </div>
  );
}
