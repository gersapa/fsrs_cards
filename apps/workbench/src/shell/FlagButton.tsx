import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";

import { createFlagGesture, type FlagGesture } from "./flagGesture";
import {
  FLAG_OPTIONS,
  flagLabel,
  readLastFlag,
  rememberLastFlag,
  toggleFlag,
} from "./flags";
import { ownerDocumentOf, ownerWindowOf } from "./portalTarget";
import styles from "./FlagButton.module.css";

export interface FlagButtonProps {
  /** Current stored flag; 0 means no flag. */
  value: number;
  /** The parent owns the API write and the card's local state. */
  onChange: (flag: number) => void | Promise<void>;
  disabled?: boolean;
  /** A flag write is in flight. */
  busy?: boolean;
  /** Review opens its palette upward; editor toolbars open it downward. */
  placement?: "above" | "below";
  /** Tooltip explaining a disabled control (new or unsaved card). */
  disabledReason?: string;
  /** Accessible name; defaults to "Card flag". */
  label?: string;
  testId?: string;
}

/**
 * The shared card-flag control.
 *
 * Single click toggles the flag (using the last color the user chose); a
 * double-click, ArrowDown, or the context-menu key opens the six-color palette
 * plus No flag. The short delay lets the second click win without ever writing
 * twice.
 */
export function FlagButton({
  value,
  onChange,
  disabled = false,
  busy = false,
  placement = "below",
  disabledReason,
  label = "Card flag",
  testId = "flag-button",
}: FlagButtonProps) {
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLSpanElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const gestureRef = useRef<FlagGesture | null>(null);
  const valueRef = useRef(value);
  const onChangeRef = useRef(onChange);
  const blockedRef = useRef(false);
  valueRef.current = value;
  onChangeRef.current = onChange;
  blockedRef.current = disabled || busy;

  useEffect(() => {
    const gesture = createFlagGesture({
      onToggle: () => {
        if (blockedRef.current) {
          return;
        }
        const next = toggleFlag(valueRef.current, readLastFlag());
        if (next > 0) {
          rememberLastFlag(next);
        }
        void onChangeRef.current(next);
      },
      onOpenPalette: () => {
        if (!blockedRef.current) {
          setOpen(true);
        }
      },
    });
    gestureRef.current = gesture;
    return () => {
      gesture.dispose();
      gestureRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!open) {
      return;
    }
    const doc = ownerDocumentOf(anchorRef.current);
    const win = ownerWindowOf(anchorRef.current);
    const onPointerDown = (event: PointerEvent) => {
      if (!anchorRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    const onDismiss = () => setOpen(false);
    doc.addEventListener("pointerdown", onPointerDown);
    doc.addEventListener("keydown", onKeyDown);
    win.addEventListener("scroll", onDismiss, true);
    win.addEventListener("resize", onDismiss);
    return () => {
      doc.removeEventListener("pointerdown", onPointerDown);
      doc.removeEventListener("keydown", onKeyDown);
      win.removeEventListener("scroll", onDismiss, true);
      win.removeEventListener("resize", onDismiss);
    };
  }, [open]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>("button") ?? [],
    );
    const current = items.find(
      (item) => item.getAttribute("aria-checked") === "true",
    );
    (current ?? items[0])?.focus();
  }, [open]);

  function choose(next: number) {
    if (next > 0) {
      rememberLastFlag(next);
    }
    void onChange(next);
    setOpen(false);
    triggerRef.current?.focus();
  }

  function handleClick(event: ReactMouseEvent<HTMLButtonElement>) {
    if (disabled || busy) {
      return;
    }
    if (open) {
      setOpen(false);
      return;
    }
    gestureRef.current?.click(event.detail);
  }

  function handleMenuKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>("button") ?? [],
    );
    if (items.length === 0) {
      return;
    }
    const current = items.indexOf(
      ownerDocumentOf(menuRef.current).activeElement as HTMLButtonElement,
    );
    const move = (next: number) => {
      event.preventDefault();
      items[(next + items.length) % items.length]?.focus();
    };
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      move(current + 1);
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      move(current - 1);
    } else if (event.key === "Home") {
      move(0);
    } else if (event.key === "End") {
      move(items.length - 1);
    } else if (event.key === "Tab") {
      setOpen(false);
    }
  }

  const currentLabel = flagLabel(value);
  const dotFlag = value >= 1 && value <= 7 ? value : undefined;
  const title =
    (disabled || busy) && disabledReason
      ? disabledReason
      : `${currentLabel}. Click to ${
          value > 0 ? "clear" : "set"
        }; double-click to choose a color.`;

  return (
    <span className={styles.anchor} ref={anchorRef}>
      <button
        ref={triggerRef}
        className={styles.trigger}
        type="button"
        aria-label={`${label}: ${currentLabel}`}
        aria-pressed={value > 0}
        aria-haspopup="menu"
        aria-expanded={open}
        title={title}
        data-flag={dotFlag}
        data-testid={testId}
        disabled={disabled || busy}
        onClick={handleClick}
        onDoubleClick={() => {
          if (!disabled && !busy) {
            gestureRef.current?.click(2);
          }
        }}
        onContextMenu={(event) => {
          if (!disabled && !busy) {
            event.preventDefault();
            setOpen(true);
          }
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ContextMenu") {
            event.preventDefault();
            if (!disabled && !busy) {
              setOpen(true);
            }
          }
        }}
      >
        <span
          className={styles.flagGlyph}
          data-flag={dotFlag}
          aria-hidden="true"
        >
          <svg width="16" height="16" viewBox="0 0 16 16">
            <path
              d="M4 14.25V2"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
            <path
              d="M4.9 2.6h6.6L10 5l1.5 2.4H4.9z"
              fill={value > 0 ? "currentColor" : "none"}
              stroke="currentColor"
              strokeWidth="1.3"
              strokeLinejoin="round"
            />
          </svg>
        </span>
      </button>

      {open ? (
        <div
          ref={menuRef}
          className={`${styles.menu} ${
            placement === "above" ? styles.menuAbove : styles.menuBelow
          }`}
          role="menu"
          aria-label={`${label} color`}
          data-testid="flag-palette"
          onKeyDown={handleMenuKeyDown}
        >
          <p className={styles.menuTitle}>{label}</p>
          <div className={styles.swatches}>
            {FLAG_OPTIONS.map((option) => (
              <button
                key={option.value}
                className={styles.swatch}
                type="button"
                role="menuitemradio"
                aria-checked={value === option.value}
                aria-label={option.name}
                title={option.name}
                data-flag={option.value}
                onClick={() => choose(option.value)}
              >
                <span
                  className={`${styles.dot} ${
                    value === option.value ? styles.dotChecked : ""
                  }`}
                  data-flag={option.value}
                  aria-hidden="true"
                />
              </button>
            ))}
          </div>
          <button
            className={styles.noFlag}
            type="button"
            role="menuitemradio"
            aria-checked={value === 0}
            onClick={() => choose(0)}
          >
            No flag
          </button>
        </div>
      ) : null}
    </span>
  );
}
