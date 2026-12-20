"use client";

import { useEffect, useRef, useState } from "react";
import { fileNameOf } from "@/lib/file-path";
import type { RbxInstance } from "@/lib/roblox/types";
import { ModelError, loadModel } from "@/components/model/load-model";
import RobloxContents from "@/components/model/RobloxContents";
import { Stage } from "@/components/model/stage";

type Shown =
  | { step: "loading"; percent: number }
  | { step: "ready"; drawable: boolean; facts: string[]; notes: string[]; contents: RbxInstance[] | null }
  | { step: "failed"; message: string };

const NO_3D = "Noteriv cannot draw 3D on this system: WebGL is turned off or not supported here.";

/**
 * A 3D file of the vault in a tab of its own: a model to turn, move and look
 * at from close by, or a Roblox model or place with a list of what is in it.
 *
 * The file is only read, never written. The page gives each file a viewer of
 * its own (a `key`), so this always starts out loading.
 */
export default function ModelViewer({ filePath }: { filePath: string }) {
  const [shown, setShown] = useState<Shown>({ step: "loading", percent: 0 });
  const [listed, setListed] = useState(false);
  const host = useRef<HTMLDivElement | null>(null);
  const stage = useRef<Stage | null>(null);
  const name = fileNameOf(filePath);

  useEffect(() => {
    let gone = false;
    const fail = (message: string) => {
      if (!gone) setShown({ step: "failed", message });
    };

    loadModel(filePath, {
      stopped: () => gone,
      onProgress: (percent) => {
        if (!gone) setShown({ step: "loading", percent });
      },
    })
      .then((model) => {
        if (gone || !model || !host.current) return;
        if (model.drawable) {
          try {
            stage.current = new Stage(host.current, `3D view of ${fileNameOf(filePath)}`, () =>
              fail("The 3D view stopped: the graphics driver took it away. Open the file again to see it.")
            );
          } catch {
            // What is in a Roblox file can be listed all the same.
            if (!model.contents) return fail(NO_3D);
            model.notes.unshift(NO_3D);
          }
          stage.current?.show(model);
        }
        const { facts, notes, contents } = model;
        setListed(contents !== null && !stage.current);
        setShown({ step: "ready", drawable: stage.current !== null, facts, notes, contents });
      })
      .catch((error) => fail(error instanceof ModelError ? error.message : `${fileNameOf(filePath)} could not be shown.`));

    return () => {
      gone = true;
      stage.current?.dispose();
      stage.current = null;
    };
  }, [filePath]);

  const ready = shown.step === "ready" ? shown : null;
  return (
    <div className="model-viewer">
      <div className="model-viewer-view">
        <div className="model-viewer-stage" ref={host} hidden={!ready?.drawable && shown.step !== "loading"} />
        {shown.step === "loading" && (
          <span className="model-viewer-message">
            Loading {name}…{shown.percent > 0 && shown.percent < 100 ? ` ${shown.percent}%` : ""}
          </span>
        )}
        {shown.step === "failed" && <span className="model-viewer-message">{shown.message}</span>}
        {ready && !ready.drawable && <span className="model-viewer-message">{ready.notes.join(" ")}</span>}
        {ready && (
          <div className="model-viewer-buttons">
            {ready.drawable && (
              <button type="button" onClick={() => stage.current?.reset()}>
                Reset view
              </button>
            )}
            {ready.contents && ready.contents.length > 0 && (
              <button type="button" aria-pressed={listed} onClick={() => setListed(!listed)}>
                Contents
              </button>
            )}
          </div>
        )}
        {ready?.drawable && (
          <div className="model-viewer-facts">
            <span>{ready.facts.join(" · ")}</span>
            {ready.notes.map((note) => (
              <span key={note} className="model-viewer-note">
                {note}
              </span>
            ))}
          </div>
        )}
      </div>
      {listed && ready?.contents && <RobloxContents instances={ready.contents} />}
    </div>
  );
}
