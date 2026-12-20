"use client";

import { useState } from "react";
import type { RbxInstance } from "@/lib/roblox/types";

/** How many of one instance's children are listed. A model can hold thousands in one row. */
const LISTED = 300;

function Row({ instance, open: openAtFirst }: { instance: RbxInstance; open: boolean }) {
  const [open, setOpen] = useState(openAtFirst);
  const { name, className, children } = instance;
  const label = (
    <>
      <span className="model-contents-name">{name || className}</span>
      {name !== className && <span className="model-contents-class">{className}</span>}
    </>
  );
  return (
    <li>
      {children.length > 0 ? (
        <button type="button" className="model-contents-row" aria-expanded={open} title={`${name} (${className})`} onClick={() => setOpen(!open)}>
          <span className="model-contents-arrow" data-open={open} />
          {label}
        </button>
      ) : (
        <span className="model-contents-row" title={`${name} (${className})`}>
          <span className="model-contents-arrow" data-none />
          {label}
        </span>
      )}
      {open && children.length > 0 && <Rows instances={children} />}
    </li>
  );
}

function Rows({ instances, open = false }: { instances: RbxInstance[]; open?: boolean }) {
  return (
    <ul>
      {instances.slice(0, LISTED).map((instance, i) => (
        <Row key={i} instance={instance} open={open} />
      ))}
      {instances.length > LISTED && <li className="model-contents-more">and {(instances.length - LISTED).toLocaleString("en-US")} more</li>}
    </ul>
  );
}

/** What is in a Roblox file, as Studio's Explorer lists it. A file with one thing at its top starts with that open. */
export default function RobloxContents({ instances }: { instances: RbxInstance[] }) {
  return (
    <nav className="model-contents" aria-label="Contents">
      <Rows instances={instances} open={instances.length === 1} />
    </nav>
  );
}
