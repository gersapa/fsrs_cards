import { useEffect, useRef, useState } from "react";
import type {
  ChangeEvent,
  FocusEvent,
  InputHTMLAttributes,
  KeyboardEvent,
} from "react";

type NumberInputBase = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "type" | "value" | "onChange"
>;

export type NumberInputProps =
  | (NumberInputBase & {
      value: number;
      fallback: number;
      allowBlank?: false;
      onChange: (value: number) => void;
    })
  | (NumberInputBase & {
      value: number | null;
      allowBlank: true;
      fallback?: never;
      onChange: (value: number | null) => void;
    });

function display(value: number | null): string {
  return value === null ? "" : String(value);
}

function parseDraft(draft: string): number | null {
  if (draft.trim() === "") {
    return null;
  }
  const parsed = Number(draft);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Numeric input that lets the user clear and retype a value.
 *
 * A field with a `fallback` keeps its last valid value while the draft is empty and
 * restores `fallback` on blur. A field with `allowBlank` emits `null` for an empty draft.
 */
export function NumberInput(props: NumberInputProps) {
  const {
    value,
    onChange,
    allowBlank,
    fallback,
    title,
    onBlur,
    onFocus,
    onKeyDown,
    ...rest
  } = props;
  const blankAllowed = allowBlank === true;
  const [draft, setDraft] = useState(() => display(value));
  const focused = useRef(false);

  useEffect(() => {
    if (!focused.current) {
      setDraft(display(value));
    }
  }, [value]);

  const emit = (next: number | null) => {
    if (blankAllowed) {
      (onChange as (value: number | null) => void)(next);
    } else if (next !== null) {
      (onChange as (value: number) => void)(next);
    }
  };

  const commit = () => {
    const parsed = parseDraft(draft);
    if (parsed !== null) {
      setDraft(String(parsed));
      if (parsed !== value) {
        emit(parsed);
      }
      return;
    }
    if (blankAllowed) {
      setDraft("");
      if (value !== null) {
        emit(null);
      }
      return;
    }
    const restored = fallback as number;
    setDraft(String(restored));
    if (restored !== value) {
      emit(restored);
    }
  };

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const next = event.target.value;
    setDraft(next);
    if (next === "") {
      if (blankAllowed) {
        emit(null);
      }
      return;
    }
    const parsed = Number(next);
    if (Number.isFinite(parsed)) {
      emit(parsed);
    }
  };

  const handleFocus = (event: FocusEvent<HTMLInputElement>) => {
    focused.current = true;
    onFocus?.(event);
  };

  const handleBlur = (event: FocusEvent<HTMLInputElement>) => {
    focused.current = false;
    commit();
    onBlur?.(event);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      commit();
    }
    onKeyDown?.(event);
  };

  return (
    <input
      {...rest}
      type="number"
      value={draft}
      title={
        title ??
        (blankAllowed ? undefined : `Leave empty to use the default (${fallback})`)
      }
      onChange={handleChange}
      onFocus={handleFocus}
      onBlur={handleBlur}
      onKeyDown={handleKeyDown}
    />
  );
}
