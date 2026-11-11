import { useEffect, useRef, useState, type CSSProperties } from "react";
import { mdiClose, mdiEyedropper, mdiPlus } from "@mdi/js";

import { DEFAULT_MASK_COLOR } from "../noteTypes/occlusion";
import { profileStorage } from "../shell/profileStorage";
import styles from "./ImageOcclusionColorPicker.module.css";

const STORAGE_KEY = "fsrs-cards.io.custom-colours";
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
const MAX_CUSTOM = 12;

/** Qt-like 12x4 basic palette, plus Anki's stock mask colors. */
const BASIC_COLORS = [
  "#000000", "#ffffff", "#808080", "#c0c0c0", "#ff0000", "#00ff00",
  "#0000ff", "#00ffff", "#ff00ff", "#ffff00", "#800000", "#008000",
  "#000080", "#008080", "#800080", "#808000", "#ff6666", "#66ff66",
  "#6666ff", "#66ffff", "#ff66ff", "#ffff66", "#994c00", "#4c9900",
  "#00004c", "#004c4c", "#4c004c", "#4c4c00", "#ffcccc", "#ccffcc",
  "#ccccff", "#ccffff", "#ffccff", "#ffffcc", "#cc9966", "#99cc66",
  "#6666cc", "#66cccc", "#cc66cc", "#cccc66", "#ff9966", "#99ff66",
  "#6699ff", "#66ff99", "#ff6699", "#99ffcc", "#ffeba2", "#e5ff73",
];

const DEFAULT_CUSTOM = [DEFAULT_MASK_COLOR, "#e5ff73"];

function loadCustomColors(): string[] {
  try {
    const raw = profileStorage()?.getItem(STORAGE_KEY);
    if (!raw) {
      return [...DEFAULT_CUSTOM];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [...DEFAULT_CUSTOM];
    }
    return parsed
      .filter(
        (entry): entry is string =>
          typeof entry === "string" && HEX_COLOR.test(entry),
      )
      .slice(0, MAX_CUSTOM);
  } catch {
    return [...DEFAULT_CUSTOM];
  }
}

function saveCustomColors(colors: string[]): void {
  try {
    profileStorage()?.setItem(STORAGE_KEY, JSON.stringify(colors));
  } catch {
    // The palette is a convenience; a blocked storage must not break the editor.
  }
}

export interface ImageOcclusionColorPickerProps {
  color: string;
  onChange: (color: string) => void;
  onClose: () => void;
  style?: CSSProperties;
}

/**
 * Modern fill-colour popover for the Image Occlusion Fill tool. The native
 * browser picker is exposed as one control alongside the basic/custom grids
 * and, where supported, the screen-colour picker.
 */
export function ImageOcclusionColorPicker({
  color,
  onChange,
  onClose,
  style,
}: ImageOcclusionColorPickerProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [customColors, setCustomColors] = useState(loadCustomColors);
  const [hexDraft, setHexDraft] = useState(color);

  useEffect(() => {
    setHexDraft(color);
  }, [color]);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        onClose();
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);

  function choose(next: string): void {
    const hex = next.toLowerCase();
    onChange(hex);
    setHexDraft(hex);
    onClose();
  }

  function commitHex(): void {
    if (HEX_COLOR.test(hexDraft)) {
      choose(hexDraft);
    } else {
      setHexDraft(color);
    }
  }

  function addCustomColor(): void {
    const next = Array.from(
      new Set([color.toLowerCase(), ...customColors]),
    ).slice(0, MAX_CUSTOM);
    setCustomColors(next);
    saveCustomColors(next);
  }

  async function pickScreenColor(): Promise<void> {
    const EyeDropper = (
      window as unknown as {
        EyeDropper?: new () => {
          open: () => Promise<{ sRGBHex: string }>;
        };
      }
    ).EyeDropper;
    if (!EyeDropper) {
      return;
    }
    try {
      const result = await new EyeDropper().open();
      if (HEX_COLOR.test(result.sRGBHex)) {
        choose(result.sRGBHex);
      }
    } catch {
      // Cancelling the picker is not an error.
    }
  }

  const canPickScreen =
    typeof window !== "undefined" && "EyeDropper" in window;

  return (
    <div
      ref={rootRef}
      className={styles.picker}
      style={style}
      role="dialog"
      aria-label="Fill colour"
    >
      <div className={styles.header}>
        <span>Fill colour</span>
        <button
          type="button"
          className={styles.close}
          aria-label="Close colour picker"
          onClick={onClose}
        >
          <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
            <path d={mdiClose} fill="currentColor" />
          </svg>
        </button>
      </div>

      <div className={styles.current}>
        <span
          className={styles.preview}
          style={{ background: color }}
          aria-hidden="true"
        />
        <label className={styles.hex}>
          <span>Hex</span>
          <input
            aria-label="Fill hex colour"
            value={hexDraft}
            spellCheck={false}
            onChange={(event) => {
              const value = event.target.value;
              setHexDraft(value);
              if (HEX_COLOR.test(value)) {
                onChange(value.toLowerCase());
              }
            }}
            onBlur={commitHex}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                commitHex();
              }
            }}
          />
        </label>
        <label className={styles.native} title="More colors…">
          <input
            type="color"
            aria-label="More colors"
            value={color}
            onChange={(event) => choose(event.target.value)}
          />
          <span style={{ background: color }} aria-hidden="true" />
        </label>
      </div>

      <div className={styles.section}>
        <span className={styles.label}>Basic colors</span>
        <div className={styles.grid}>
          {BASIC_COLORS.map((entry) => (
            <button
              key={entry}
              type="button"
              className={styles.swatch}
              style={{ background: entry }}
              aria-label={`Basic colour ${entry}`}
              onClick={() => choose(entry)}
            />
          ))}
        </div>
      </div>

      <div className={styles.section}>
        <div className={styles.labelRow}>
          <span className={styles.label}>Custom colors</span>
          <button
            type="button"
            className={styles.add}
            onClick={addCustomColor}
          >
            <svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true">
              <path d={mdiPlus} fill="currentColor" />
            </svg>
            Add current
          </button>
        </div>
        {customColors.length > 0 ? (
          <div className={styles.grid}>
            {customColors.map((entry) => (
              <button
                key={entry}
                type="button"
                className={styles.swatch}
                style={{ background: entry }}
                aria-label={`Custom colour ${entry}`}
                onClick={() => choose(entry)}
              />
            ))}
          </div>
        ) : (
          <p className={styles.empty}>Add a colour to reuse it later.</p>
        )}
      </div>

      {canPickScreen ? (
        <button
          type="button"
          className={styles.eyedropper}
          onClick={() => void pickScreenColor()}
        >
          <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
            <path d={mdiEyedropper} fill="currentColor" />
          </svg>
          Pick screen color
        </button>
      ) : null}
    </div>
  );
}
