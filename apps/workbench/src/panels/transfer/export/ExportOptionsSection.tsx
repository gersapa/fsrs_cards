import type { NoteTypeOut } from "@fsrs-cards/api-client";

import { HelpButton } from "../../../shell/HelpButton";
import {
  TRANSFER_DELIMITER_OPTIONS,
} from "../../../transfer/transferPreferences";
import styles from "../TransferPanel.module.css";
import type {
  ExportFormatId,
  ExportOptionsState,
  TagSeparator,
} from "./exportModel";

interface ExportOptionsSectionProps {
  format: ExportFormatId;
  options: ExportOptionsState;
  noteTypes: NoteTypeOut[];
  /** The resolved UWorld note type name from the live summary, if any. */
  fszcNoteType: string | null;
  disabled: boolean;
  onChange(update: Partial<ExportOptionsState>): void;
}

const EXPORT_DELIMITERS = TRANSFER_DELIMITER_OPTIONS.filter(
  (option) => option.value !== "",
);

function ArchiveOptions({
  options,
  disabled,
  onChange,
}: {
  options: ExportOptionsState;
  disabled: boolean;
  onChange(update: Partial<ExportOptionsState>): void;
}) {
  return (
    <>
      <label className={styles.field}>
        <span>Contents</span>
        <select
          data-testid="export-mode"
          value={options.mode}
          disabled={disabled}
          onChange={(event) =>
            onChange({
              mode: event.target.value === "fresh" ? "fresh" : "full",
            })
          }
        >
          <option value="full">Full fidelity</option>
          <option value="fresh">Fresh copy (no scheduling history)</option>
        </select>
      </label>
      <label className={styles.inlineCheckbox}>
        <input
          type="checkbox"
          data-testid="export-include-media"
          checked={options.includeMedia}
          disabled={disabled}
          onChange={(event) =>
            onChange({ includeMedia: event.target.checked })
          }
        />
        Include referenced media
      </label>
      <label className={styles.inlineCheckbox}>
        <input
          type="checkbox"
          data-testid="export-include-presets"
          checked={options.includePresets}
          disabled={disabled}
          onChange={(event) =>
            onChange({ includePresets: event.target.checked })
          }
        />
        Include deck presets
      </label>
      {options.mode === "fresh" ? (
        <p className={styles.warning} data-testid="export-fresh-warning">
          A fresh copy removes review history, FSRS state and due dates, flags,
          suspensions, burials, sessions, presentations, plans, assistant
          proposals, groups, priorities, and weight profiles. Presets, FSRS
          parameters, and settings return to defaults; cards become new.
        </p>
      ) : null}
      {!options.includeMedia ? (
        <p className={styles.hint} data-testid="export-media-warning">
          Media bytes are left out. Notes keep their references and show a
          missing-media placeholder until the bytes are added separately.
        </p>
      ) : null}
    </>
  );
}

function NotesTableOptions({
  options,
  noteTypes,
  disabled,
  onChange,
}: {
  options: ExportOptionsState;
  noteTypes: NoteTypeOut[];
  disabled: boolean;
  onChange(update: Partial<ExportOptionsState>): void;
}) {
  const mixed = !options.noteType;
  return (
    <>
      <label className={styles.field}>
        <span>Note type</span>
        <select
          data-testid="export-note-type"
          value={options.noteType}
          disabled={disabled}
          onChange={(event) => onChange({ noteType: event.target.value })}
        >
          <option value="">All note types (mixed)</option>
          {noteTypes.map((type) => (
            <option key={type.key} value={type.key}>
              {type.name}
            </option>
          ))}
        </select>
        <span className={styles.hint}>
          {mixed
            ? "Mixed types write Field 1…N labels and always include the note-type column."
            : "One note type writes its real field names."}
        </span>
        {mixed ? (
          <span className={styles.hint} data-testid="export-mixed-hint">
            Rows of a shorter note type leave the trailing field columns empty.
            Use Deck archive to move a deck with its exact fields.
          </span>
        ) : null}
      </label>
      <label className={styles.field}>
        <span>Delimiter</span>
        <select
          data-testid="export-delimiter"
          value={options.delimiter}
          disabled={disabled}
          onChange={(event) =>
            onChange({ delimiter: event.target.value as ExportOptionsState["delimiter"] })
          }
        >
          {EXPORT_DELIMITERS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      <label className={styles.field}>
        <span>Tag separator</span>
        <select
          data-testid="export-tag-separator"
          value={options.tagSeparator}
          disabled={disabled}
          onChange={(event) =>
            onChange({ tagSeparator: event.target.value as TagSeparator })
          }
        >
          <option value="semicolon">Semicolon</option>
          <option value="whitespace">Whitespace</option>
        </select>
      </label>
      <label className={styles.inlineCheckbox}>
        <input
          type="checkbox"
          data-testid="export-html"
          checked={options.html}
          disabled={disabled}
          onChange={(event) => onChange({ html: event.target.checked })}
        />
        HTML values
      </label>
      <div className={`${styles.field} ${styles.fieldWide}`}>
        <span>Special columns</span>
        <div className={styles.columnToggleGrid}>
          <label className={styles.inlineCheckbox}>
            <input
              type="checkbox"
              data-testid="export-column-note-type"
              checked={mixed || options.includeNoteType}
              disabled={disabled || mixed}
              onChange={(event) =>
                onChange({ includeNoteType: event.target.checked })
              }
            />
            Note type
          </label>
          <label className={styles.inlineCheckbox}>
            <input
              type="checkbox"
              data-testid="export-column-deck"
              checked={options.includeDeck}
              disabled={disabled}
              onChange={(event) =>
                onChange({ includeDeck: event.target.checked })
              }
            />
            Deck
          </label>
          <label className={styles.inlineCheckbox}>
            <input
              type="checkbox"
              data-testid="export-column-tags"
              checked={options.includeTags}
              disabled={disabled}
              onChange={(event) =>
                onChange({ includeTags: event.target.checked })
              }
            />
            Tags
          </label>
          <label className={styles.inlineCheckbox}>
            <input
              type="checkbox"
              data-testid="export-column-guid"
              checked={options.includeGuid}
              disabled={disabled}
              onChange={(event) =>
                onChange({ includeGuid: event.target.checked })
              }
            />
            GUID
          </label>
          <label className={styles.inlineCheckbox}>
            <input
              type="checkbox"
              data-testid="export-column-priority"
              checked={options.includePriority}
              disabled={disabled}
              onChange={(event) =>
                onChange({ includePriority: event.target.checked })
              }
            />
            Priority
          </label>
          <label className={styles.inlineCheckbox}>
            <input
              type="checkbox"
              data-testid="export-column-retention"
              checked={options.includeRetention}
              disabled={disabled}
              onChange={(event) =>
                onChange({ includeRetention: event.target.checked })
              }
            />
            Retention
          </label>
        </div>
      </div>
    </>
  );
}

function CardsTableOptions({
  options,
  disabled,
  onChange,
}: {
  options: ExportOptionsState;
  disabled: boolean;
  onChange(update: Partial<ExportOptionsState>): void;
}) {
  return (
    <>
      <label className={styles.field}>
        <span>Delimiter</span>
        <select
          data-testid="export-delimiter"
          value={options.delimiter}
          disabled={disabled}
          onChange={(event) =>
            onChange({
              delimiter: event.target.value as ExportOptionsState["delimiter"],
            })
          }
        >
          {EXPORT_DELIMITERS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      <label className={styles.inlineCheckbox}>
        <input
          type="checkbox"
          data-testid="export-html"
          checked={options.html}
          disabled={disabled}
          onChange={(event) => onChange({ html: event.target.checked })}
        />
        HTML values
      </label>
      <p className={styles.hint}>
        One row per active card with visible Question and Answer columns. The
        cards table is presentation-only and carries no metadata.
      </p>
    </>
  );
}

function UworldOptions({
  options,
  fszcNoteType,
  disabled,
  onChange,
}: {
  options: ExportOptionsState;
  fszcNoteType: string | null;
  disabled: boolean;
  onChange(update: Partial<ExportOptionsState>): void;
}) {
  return (
    <>
      <label className={styles.field}>
        <span>Qbank id</span>
        <input
          data-testid="export-qbank-id"
          value={options.qbankId}
          disabled={disabled}
          placeholder="uworld_step1"
          onChange={(event) => onChange({ qbankId: event.target.value })}
        />
      </label>
      <label className={styles.field}>
        <span>Year</span>
        <input
          data-testid="export-year"
          value={options.year}
          disabled={disabled}
          placeholder="2026"
          inputMode="numeric"
          onChange={(event) => onChange({ year: event.target.value })}
        />
      </label>
      <label className={`${styles.field} ${styles.fieldWide}`}>
        <span>Deck path hint</span>
        <input
          data-testid="export-deck-path"
          value={options.deckPath}
          disabled={disabled}
          placeholder="UWorld Step 1::2026"
          onChange={(event) => onChange({ deckPath: event.target.value })}
        />
        <span className={styles.hint}>
          Optional. Import prefills the deck from this hint; missing paths are
          created there.
        </span>
      </label>
      <label className={styles.inlineCheckbox}>
        <input
          type="checkbox"
          data-testid="export-include-media"
          checked={options.includeMedia}
          disabled={disabled}
          onChange={(event) =>
            onChange({ includeMedia: event.target.checked })
          }
        />
        Include referenced media
      </label>
      <p className={styles.hint}>
        {fszcNoteType
          ? `Exports ${fszcNoteType} with GUID, question_id, fields, tags, priority, retention, and the embedded note type.`
          : "The scope must resolve to one Multiple Choice note type."}
      </p>
    </>
  );
}

export function ExportOptionsSection({
  format,
  options,
  noteTypes,
  fszcNoteType,
  disabled,
  onChange,
}: ExportOptionsSectionProps) {
  return (
    <section className={styles.section} data-testid="export-options">
      <div className={styles.sectionHeader}>
        <h2>
          Options{" "}
          <HelpButton
            topic="transfer"
            hint="Format-specific export options. Behavior such as the table delimiter is remembered for this profile; scope and destination are per run."
            subject="Export options"
          />
        </h2>
      </div>
      <div className={styles.fieldGrid}>
        {format === "fsz" || format === "fszd" ? (
          <ArchiveOptions
            options={options}
            disabled={disabled}
            onChange={onChange}
          />
        ) : null}
        {format === "notes" ? (
          <NotesTableOptions
            options={options}
            noteTypes={noteTypes}
            disabled={disabled}
            onChange={onChange}
          />
        ) : null}
        {format === "cards" ? (
          <CardsTableOptions
            options={options}
            disabled={disabled}
            onChange={onChange}
          />
        ) : null}
        {format === "fszc" ? (
          <UworldOptions
            options={options}
            fszcNoteType={fszcNoteType}
            disabled={disabled}
            onChange={onChange}
          />
        ) : null}
      </div>
    </section>
  );
}
