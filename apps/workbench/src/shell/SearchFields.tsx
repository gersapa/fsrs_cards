import type {
  CSSProperties,
  KeyboardEventHandler,
  ReactNode,
  RefObject,
} from "react";

import { HelpButton } from "./HelpButton";
import { SparkleIcon } from "./searchIcons";
import styles from "./SearchFields.module.css";

export interface SearchInputSpec {
  value: string;
  onChange(value: string): void;
  onKeyDown?: KeyboardEventHandler<HTMLInputElement>;
  inputRef?: RefObject<HTMLInputElement | null>;
  label: string;
  placeholder: string;
}

export interface MeaningInputSpec extends SearchInputSpec {
  disabled?: boolean;
  title?: string;
}

export interface SearchFieldsProps {
  keyword: SearchInputSpec;
  meaning: MeaningInputSpec;
  matchCase: boolean;
  onToggleMatchCase(): void;
  onClear(): void;
  clearDisabled?: boolean;
  clearTitle: string;
  helpSubject: string;
  helpHint: string;
  /** Surface-specific controls, kept in the same visual order as Browse. */
  beforeMatch?: ReactNode;
  afterMatch?: ReactNode;
  afterClear?: ReactNode;
  /** Browse's draggable grammar/meaning divider. */
  separator?: ReactNode;
  fieldsRef?: RefObject<HTMLDivElement | null>;
  fieldsStyle?: CSSProperties;
  className?: string;
  testId?: string;
  meaningTestId?: string;
  matchCaseTestId?: string;
  clearTestId?: string;
}

/**
 * The grammar + meaning search fields shared by Browse and Quick Search.
 *
 * The engine and semantics are identical; each surface supplies its own action
 * slots. Enter behavior stays with the parent: Browse submits a form, Quick
 * Search reviews the focused result.
 */
export function SearchFields({
  keyword,
  meaning,
  matchCase,
  onToggleMatchCase,
  onClear,
  clearDisabled = false,
  clearTitle,
  helpSubject,
  helpHint,
  beforeMatch,
  afterMatch,
  afterClear,
  separator,
  fieldsRef,
  fieldsStyle,
  className,
  testId,
  meaningTestId,
  matchCaseTestId,
  clearTestId,
}: SearchFieldsProps) {
  return (
    <div
      className={`${styles.row}${className ? ` ${className}` : ""}`}
      data-testid={testId}
    >
      <div
        ref={fieldsRef}
        className={`${styles.fields} ${
          separator ? styles.split : styles.noSplit
        }`}
        style={fieldsStyle}
      >
        <input
          ref={keyword.inputRef}
          className={styles.keyword}
          type="search"
          aria-label={keyword.label}
          placeholder={keyword.placeholder}
          value={keyword.value}
          onChange={(event) => keyword.onChange(event.target.value)}
          onKeyDown={keyword.onKeyDown}
        />
        {separator}
        <div
          className={styles.meaning}
          data-testid={meaningTestId}
        >
          <span className={styles.meaningIcon} aria-hidden="true">
            <SparkleIcon />
          </span>
          <input
            ref={meaning.inputRef}
            className={styles.meaningInput}
            type="search"
            aria-label={meaning.label}
            placeholder={meaning.placeholder}
            value={meaning.value}
            disabled={meaning.disabled}
            title={meaning.title}
            onChange={(event) => meaning.onChange(event.target.value)}
            onKeyDown={meaning.onKeyDown}
          />
        </div>
      </div>
      {beforeMatch}
      <button
        type="button"
        className={styles.textAction}
        aria-label="Match case"
        aria-pressed={matchCase}
        title={
          matchCase
            ? "Match case on: text is matched exactly"
            : "Match case off: text is matched ignoring case"
        }
        data-testid={matchCaseTestId}
        onClick={onToggleMatchCase}
      >
        Aa
      </button>
      {afterMatch}
      <button
        type="button"
        className={styles.textAction}
        title={clearTitle}
        disabled={clearDisabled}
        data-testid={clearTestId}
        onClick={onClear}
      >
        Clear
      </button>
      {afterClear}
      <HelpButton
        topic="browse"
        subject={helpSubject}
        hint={helpHint}
      />
    </div>
  );
}
