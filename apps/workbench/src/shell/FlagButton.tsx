import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type RefObject,
} from "react";

import {
  FLAG_OPTIONS,
  flagLabel,
  rememberLastFlag,
} from "./flags";
import { ownerDocumentOf, ownerWindowOf } from "./portalTarget";
import styles from "./FlagButton.module.css";

export interface FlagButtonProps {
  /** Current stored flag; 0 means no flag. */
  value: number;
  /** The host owns the palette's open state so F can toggle it. */
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The parent owns the API write and the card's local state. */
  onChange: (flag: number) => void | Promise<void>;
  disabled?: boolean;
  /** A flag write is in flight. */
  busy?: boolean;
  /** Review opens its palette upward; editor toolbars open it downward. */
  placement?: "above" | "below";
  /** Tooltip explaining a disabled control (new or unsaved card). */
  disabledReason?: string;
  /** Accessible name; defaults to "Flags". */
  label?: string;
  testId?: string;
  /** Optional outer ref so a shortcut can restore focus to the trigger. */
  triggerRef?: RefObject<HTMLButtonElement | null>;
}

/**
 * The shared card-flag control.
 *
 * Left-click opens the palette and right-click clears the flag. In the palette
 * Left/Right move, Space selects or deselects the pending choice (deselecting
 * clears), Enter commits, and Escape cancels. A click on a color commits at
 * once. The stored flag changes only on commit.
 */
export function FlagButton({
  value,
  open,
  onOpenChange,
  onChange,
  disabled = false,
  busy = false,
  placement = "below",
  disabledReason,
  label = "Flags",
  testId = "flag-button",
  triggerRef,
}: FlagButtonProps) {
  const [pending, setPending] = useState(value);
  const anchorRef = useRef<HTMLSpanElement>(null);
  const localTriggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const onOpenChangeRef = useRef(onOpenChange);
  const onChangeRef = useRef(onChange);
  const valueRef = useRef(value);
  const blockedRef = useRef(false);
  onOpenChangeRef.current = onOpenChange;
  onChangeRef.current = onChange;
  valueRef.current = value;
  blockedRef.current = disabled || busy;

  function setTriggerNode(node: HTMLButtonElement | null) {
    localTriggerRef.current = node;
    if (triggerRef) {
      triggerRef.current = node;
    }
  }

  function focusTrigger() {
    localTriggerRef.current?.focus();
  }

  function close() {
    onOpenChangeRef.current(false);
  }

  function paletteItems(): HTMLButtonElement[] {
    return Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>(
        "button[data-flag]",
      ) ?? [],
    );
  }

  // Seed the pending choice and land focus on the stored color when opening.
  useEffect(() => {
    if (!open) {
      return;
    }
    setPending(valueRef.current);
    const items = paletteItems();
    const current = items.find(
      (item) => Number(item.dataset.flag) === valueRef.current,
    );
    (current ?? items[0])?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const doc = ownerDocumentOf(anchorRef.current);
    const win = ownerWindowOf(anchorRef.current);
    const onPointerDown = (event: PointerEvent) => {
      if (!anchorRef.current?.contains(event.target as Node)) {
        close();
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        close();
        focusTrigger();
      }
    };
    const onDismiss = () => close();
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

  function commit(next: number) {
    if (next > 0) {
      rememberLastFlag(next);
    }
    if (next !== valueRef.current) {
      void onChangeRef.current(next);
    }
    close();
    focusTrigger();
  }

  function handleClick(event: ReactMouseEvent<HTMLButtonElement>) {
    if (disabled || busy) {
      return;
    }
    if (open && event.detail > 1) {
      // The second click of a double-click must not close a palette the first
      // click just opened.
      return;
    }
    onOpenChange(!open);
  }

  function handleMenuKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const items = paletteItems();
    if (items.length === 0) {
      return;
    }
    if (event.key === "Tab") {
      close();
      return;
    }
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      const focused = event.target as HTMLElement | null;
      const focusedItem =
        focused?.closest<HTMLButtonElement>("[data-flag]") ?? null;
      const current = focusedItem ? items.indexOf(focusedItem) : -1;
      const delta = event.key === "ArrowRight" ? 1 : -1;
      const next =
        current < 0
          ? delta > 0
            ? 0
            : items.length - 1
          : (current + delta + items.length) % items.length;
      items[next]?.focus();
      return;
    }
    if (event.key === " " || event.key === "Spacebar") {
      event.preventDefault();
      event.stopPropagation();
      const item = (event.target as HTMLElement | null)?.closest<HTMLButtonElement>(
        "[data-flag]",
      );
      if (!item) {
        return;
      }
      const focused = Number(item.dataset.flag ?? "0");
      setPending((current) => (current === focused ? 0 : focused));
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      commit(pending);
    }
  }

  const currentLabel = flagLabel(value);
  const dotFlag = value >= 1 && value <= 7 ? value : undefined;
  const title =
    (disabled || busy) && disabledReason
      ? disabledReason
      : `${currentLabel}. Choose a flag (F). Right-click clears.`;

  return (
    <span className={styles.anchor} ref={anchorRef}>
      <button
        ref={setTriggerNode}
        className={styles.trigger}
        type="button"
        aria-label={`${label}: ${currentLabel}`}
        aria-pressed={value > 0}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-keyshortcuts="F Alt+F"
        title={title}
        data-flag={dotFlag}
        data-testid={testId}
        disabled={disabled || busy}
        onClick={handleClick}
        onContextMenu={(event) => {
          if (disabled || busy) {
            return;
          }
          event.preventDefault();
          if (open) {
            close();
          }
          if (value !== 0) {
            void onChangeRef.current(0);
          }
          focusTrigger();
        }}
        onKeyDown={(event) => {
          if (
            (event.key === "ArrowDown" || event.key === "ContextMenu") &&
            !open &&
            !disabled &&
            !busy
          ) {
            event.preventDefault();
            onOpenChange(true);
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
          aria-label={`${label} palette`}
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
                aria-checked={pending === option.value}
                aria-label={option.name}
                title={option.name}
                data-flag={option.value}
                onClick={() => commit(option.value)}
              >
                <span
                  className={`${styles.dot} ${
                    pending === option.value ? styles.dotChecked : ""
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
            aria-checked={pending === 0}
            data-flag="0"
            onClick={() => commit(0)}
          >
            No flag
          </button>
        </div>
      ) : null}
    </span>
  );
}
