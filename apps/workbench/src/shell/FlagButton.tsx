import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type Ref,
  type RefObject,
} from "react";

import {
  FLAG_OPTIONS,
  flagLabel,
  nextFlagChoice,
  rememberLastFlag,
} from "./flags";
import { FlagGlyph } from "./FlagGlyph";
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
  /** Lets the host advance the open palette with another F press. */
  ref?: Ref<FlagButtonHandle>;
}

export interface FlagButtonHandle {
  /**
   * Advance the open palette's highlight to the next choice. Returns false
   * when the palette is closed, so the host can open it instead.
   */
  cycleSelection(): boolean;
}

/**
 * The shared card-flag control.
 *
 * Left-click opens the palette and right-click clears the flag. The host's F
 * shortcut opens it; while it is open, each further F advances the highlight
 * through the colors and No flag. Left/Right move the highlight, Space or
 * Enter commits the highlighted choice, and Escape cancels. A click on a color
 * commits at once. The stored flag changes only on commit.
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
  ref,
}: FlagButtonProps) {
  const [pending, setPending] = useState(value);
  const anchorRef = useRef<HTMLSpanElement>(null);
  const localTriggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const onOpenChangeRef = useRef(onOpenChange);
  const onChangeRef = useRef(onChange);
  const valueRef = useRef(value);
  const pendingRef = useRef(value);
  const openRef = useRef(open);
  const blockedRef = useRef(false);
  onOpenChangeRef.current = onOpenChange;
  onChangeRef.current = onChange;
  valueRef.current = value;
  pendingRef.current = pending;
  openRef.current = open;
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

  /** Move the highlight to the next choice while the palette is open. */
  function cycleSelection(): boolean {
    if (!openRef.current) {
      return false;
    }
    if (!blockedRef.current) {
      const next = nextFlagChoice(pendingRef.current);
      pendingRef.current = next;
      setPending(next);
      const items = paletteItems();
      const target = items.find((item) => Number(item.dataset.flag) === next);
      (target ?? items[0])?.focus();
    }
    return true;
  }

  useImperativeHandle(ref, () => ({ cycleSelection }));

  // Seed the pending choice and land focus on the stored color when opening.
  // Layout timing: the menu is visible only after this runs, so the next F
  // cannot arrive before the seeded choice.
  useLayoutEffect(() => {
    if (!open) {
      return;
    }
    pendingRef.current = valueRef.current;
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
      const item = items[next];
      if (item) {
        const value = Number(item.dataset.flag ?? "0");
        pendingRef.current = value;
        setPending(value);
        item.focus();
      }
      return;
    }
    if (
      event.key === " " ||
      event.key === "Spacebar" ||
      event.key === "Enter"
    ) {
      event.preventDefault();
      event.stopPropagation();
      const item = (event.target as HTMLElement | null)?.closest<HTMLButtonElement>(
        "[data-flag]",
      );
      commit(item ? Number(item.dataset.flag ?? "0") : pendingRef.current);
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
          <FlagGlyph filled={value > 0} />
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
