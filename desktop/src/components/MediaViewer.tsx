"use client";

import { useEffect, useRef, useState, type SyntheticEvent } from "react";
import { fileNameOf } from "@/lib/file-path";
import { MAX_PLAYABLE_BYTES, READ_AT_ONCE_BYTES, playerKind, sizeInWords } from "@/lib/media-files";
import {
  cannotPlay,
  holdMedia,
  isLoaded,
  loadMedia,
  mediaSize,
  noSupport,
  preloadFor,
  releaseMedia,
  systemPlays,
  unloadPlayers,
} from "@/components/markdown/renderers/media-player";

type Shown =
  | { step: "asking" }
  | { step: "waiting"; size: number }
  | { step: "loading"; percent: number | null }
  | { step: "ready"; url: string }
  | { step: "unreadable" }
  | { step: "tooLarge"; size: number }
  | { step: "unplayable" }
  | { step: "unsupported" };

/** Where each file was left, so that a tab come back to goes on from there. */
const leftAt = new Map<string, number>();

/**
 * A video or sound file of the vault in a tab of its own, as a picture has.
 *
 * The file is read through the app, piece by piece, and handed to the
 * system's player: file:// is blocked in the webview. A small file is read
 * as soon as the tab is shown, and waits there to be played. A large one
 * shows a start button first: a tab can be one of those opened again when
 * the app starts, and a player holds all of its file in memory.
 *
 * The page gives each file a viewer of its own (a `key`), so this always
 * starts out asking.
 */
export default function MediaViewer({ filePath }: { filePath: string }) {
  const [shown, setShown] = useState<Shown>(() => (systemPlays() ? { step: "asking" } : { step: "unsupported" }));
  // Set once the file is to be read: at once for a small file, on the press for a large one.
  const [wanted, setWanted] = useState(false);
  const name = fileNameOf(filePath);
  const sound = playerKind(filePath) === "audio";
  // A sound file, or a .webm that turned out to hold sound only (the app's
  // own recordings): it gets the player for sound, which has a line to move
  // along where the video player, with no picture, has a button and no more.
  const [soundOnly, setSoundOnly] = useState(sound);
  // The press on the start button asked for the file to play, so it starts once it is here.
  const startWhenReady = useRef(false);
  const box = useRef<HTMLDivElement | null>(null);

  // The tab is left: the player lets go of its copy of the file before it goes.
  useEffect(() => {
    const element = box.current;
    return () => unloadPlayers(element);
  }, []);

  useEffect(() => {
    if (!systemPlays()) return;
    let gone = false;
    holdMedia(filePath);
    // A file that was played and is still here costs nothing to ask for.
    const size = isLoaded(filePath) ? Promise.resolve(0) : mediaSize(filePath);
    size.then((bytes) => {
      if (gone) return;
      if (bytes !== null && bytes > MAX_PLAYABLE_BYTES) setShown({ step: "tooLarge", size: bytes });
      else if (bytes !== null && bytes > READ_AT_ONCE_BYTES) setShown({ step: "waiting", size: bytes });
      // Small, or of a size the app cannot tell without reading: reading says what is wrong, if anything.
      else setWanted(true);
    });
    return () => {
      gone = true;
      releaseMedia(filePath);
    };
  }, [filePath]);

  useEffect(() => {
    if (!wanted) return;
    let gone = false;
    loadMedia(filePath, (here, size) => {
      if (!gone && size > 0) setShown({ step: "loading", percent: Math.floor((here / size) * 100) });
    })
      .catch(() => null)
      .then((result) => {
        if (gone) return;
        if (!result) setShown({ step: "unreadable" });
        else if ("tooLarge" in result) setShown({ step: "tooLarge", size: result.tooLarge });
        else setShown({ step: "ready", url: result.url });
      });
    return () => {
      gone = true;
    };
  }, [filePath, wanted]);

  const start = () => {
    startWhenReady.current = true;
    setShown({ step: "loading", percent: null });
    setWanted(true);
  };

  const message =
    shown.step === "asking"
      ? ""
      : shown.step === "loading"
        ? shown.percent === null || shown.percent === 0
          ? `Loading ${name}…`
          : `Loading ${name}… ${shown.percent}%`
        : shown.step === "unreadable"
          ? `${name} could not be read.`
          : shown.step === "tooLarge"
            ? `${name} is too large to play here (${sizeInWords(shown.size)}). A file of up to ${sizeInWords(MAX_PLAYABLE_BYTES)} plays in the app.`
            : shown.step === "unplayable"
              ? cannotPlay(name, sound ? "audio" : "video")
              : shown.step === "unsupported"
                ? noSupport(name)
                : null;

  // The same for both players: go on from where the file was left, and say when it cannot be played.
  const playing = {
    controls: true,
    preload: preloadFor(soundOnly ? "audio" : "video"),
    title: name,
    onLoadedMetadata: (event: SyntheticEvent<HTMLMediaElement>) => {
      const player = event.currentTarget;
      if (player instanceof HTMLVideoElement && player.videoWidth === 0) {
        // No picture: the player for sound takes over, and does the rest when it is ready.
        setSoundOnly(true);
        return;
      }
      const at = leftAt.get(filePath);
      if (at !== undefined && at > 0 && at < player.duration - 1) player.currentTime = at;
      if (startWhenReady.current) {
        startWhenReady.current = false;
        player.play().catch(() => {});
      }
    },
    onTimeUpdate: (event: SyntheticEvent<HTMLMediaElement>) => leftAt.set(filePath, event.currentTarget.currentTime),
    onEnded: () => leftAt.delete(filePath),
    onError: () => setShown({ step: "unplayable" }),
  };

  return (
    <div className="media-viewer" ref={box}>
      {shown.step === "waiting" ? (
        <span className={`md-media md-media-${sound ? "audio" : "video"}`}>
          <button type="button" className="md-media-start" title={sound ? "Play" : "Play video"} onClick={start}>
            <span className="md-media-glyph" />
            <span className="md-media-name">
              {name} · {sizeInWords(shown.size)}
            </span>
          </button>
        </span>
      ) : shown.step !== "ready" ? (
        <span className="media-viewer-message">{message}</span>
      ) : soundOnly ? (
        <div className="media-viewer-sound">
          <span className="media-viewer-name">{name}</span>
          <audio className="media-viewer-sound-player" src={shown.url} {...playing} />
        </div>
      ) : (
        <video className="media-viewer-player" src={shown.url} {...playing} />
      )}
    </div>
  );
}
