import type { FileInspectOut } from "@fsrs-cards/api-client";

import { HelpButton } from "../../../shell/HelpButton";
import {
  archiveOptionVisibility,
  retentionProblem,
  uworldHasSourceField,
  uworldTypeChoices,
  type ArchiveMode,
  type ExistingNotes,
  type HtmlMode,
  type MatchScope,
  type TagSeparator,
  type UpdateCondition,
  type UworldTypeMode,
} from "./importModel";
import type { NoteTypeOut } from "@fsrs-cards/api-client";
import styles from "../TransferPanel.module.css";

export interface ImportOptionsState {
  firstRowHeader: boolean;
  delimiter: string;
  tagSeparator: TagSeparator;
  htmlMode: HtmlMode;
  existingNotes: ExistingNotes;
  matchScope: MatchScope;
  tagAll: string;
  tagUpdated: string;
  defaultPriority: number;
  defaultRetention: string;
  archiveMode: ArchiveMode;
  includeLearningProgress: boolean;
  notesUpdate: UpdateCondition;
  noteTypesUpdate: UpdateCondition;
  uworldTypeMode: UworldTypeMode;
  uworldNoteTypeKey: string;
  uworldSource: string;
  replaceExistingSource: boolean;
}

interface OptionsSectionProps {
  kind: "csv" | "archive" | "fszc";
  inspection: FileInspectOut;
  noteTypes: NoteTypeOut[];
  options: ImportOptionsState;
  onChange(update: Partial<ImportOptionsState>): void;
  canRestore: boolean;
  htmlDetected: boolean;
  retentionError: string | null;
  firstRowHeaderDetected?: boolean | null;
}

function noteOptions(
  options: ImportOptionsState,
  onChange: (update: Partial<ImportOptionsState>) => void,
  retentionError: string | null,
) {
  return (
    <>
      <label className={styles.field}>
        <span>Existing notes</span>
        <select
          data-testid="import-existing-notes"
          value={options.existingNotes}
          onChange={(event) =>
            onChange({ existingNotes: event.target.value as ExistingNotes })
          }
        >
          <option value="update">Update</option>
          <option value="preserve">Preserve</option>
          <option value="duplicate">Duplicate</option>
        </select>
      </label>
      <label className={styles.field}>
        <span>Match by</span>
        <select
          data-testid="import-match-scope"
          value={options.matchScope}
          onChange={(event) =>
            onChange({ matchScope: event.target.value as MatchScope })
          }
        >
          <option value="notetype">Note type</option>
          <option value="notetype_and_deck">Note type and deck</option>
        </select>
      </label>
      <label className={styles.field}>
        <span>Default priority</span>
        <select
          data-testid="import-default-priority"
          value={options.defaultPriority}
          onChange={(event) =>
            onChange({ defaultPriority: Number(event.target.value) })
          }
        >
          {[1, 2, 3, 4, 5].map((value) => (
            <option key={value} value={value}>
              {value}
            </option>
          ))}
        </select>
      </label>
      <label className={styles.field}>
        <span>Default retention</span>
        <input
          data-testid="import-default-retention"
          value={options.defaultRetention}
          placeholder="90, 90%, or 0.90"
          onChange={(event) =>
            onChange({ defaultRetention: event.target.value })
          }
        />
        {retentionError ? (
          <span className={styles.warning}>{retentionError}</span>
        ) : (
          <span className={styles.hint}>Inherit when empty.</span>
        )}
      </label>
      <label className={styles.field}>
        <span>Tag all notes</span>
        <input
          data-testid="import-tag-all"
          value={options.tagAll}
          placeholder="tag; another"
          onChange={(event) => onChange({ tagAll: event.target.value })}
        />
      </label>
      <label className={styles.field}>
        <span>Tag updated notes</span>
        <input
          data-testid="import-tag-updated"
          value={options.tagUpdated}
          placeholder="tag; another"
          onChange={(event) => onChange({ tagUpdated: event.target.value })}
        />
      </label>
    </>
  );
}

function CsvOptions({
  options,
  onChange,
  htmlDetected,
  firstRowHeaderDetected,
}: {
  options: ImportOptionsState;
  onChange: (update: Partial<ImportOptionsState>) => void;
  htmlDetected: boolean;
  firstRowHeaderDetected?: boolean | null;
}) {
  const htmlChecked =
    options.htmlMode === "auto"
      ? htmlDetected
      : options.htmlMode === "on";
  return (
    <>
      <label className={styles.inlineCheckbox}>
        <input
          type="checkbox"
          data-testid="import-first-row-header"
          checked={options.firstRowHeader}
          onChange={(event) =>
            onChange({ firstRowHeader: event.target.checked })
          }
        />
        First row contains column names
      </label>
      {typeof firstRowHeaderDetected === "boolean" ? (
        <p className={styles.hint} data-testid="import-header-detected">
          {firstRowHeaderDetected
            ? "Detected a column-name row."
            : "No column-name row detected; the first row will import as data."}
        </p>
      ) : null}
      <label className={styles.field}>
        <span>Separator</span>
        <select
          data-testid="import-delimiter"
          value={options.delimiter}
          onChange={(event) =>
            onChange({ delimiter: event.target.value })
          }
        >
          <option value="">Guess from the file</option>
          <option value=",">Comma</option>
          <option value={"\t"}>Tab</option>
          <option value=";">Semicolon</option>
          <option value="|">Pipe</option>
          <option value=":">Colon</option>
          <option value=" ">Space</option>
        </select>
      </label>
      <label className={styles.field}>
        <span>Tag separator</span>
        <select
          data-testid="import-tag-separator"
          value={options.tagSeparator}
          onChange={(event) =>
            onChange({ tagSeparator: event.target.value as TagSeparator })
          }
        >
          <option value="semicolon">Semicolon</option>
          <option value="whitespace">Whitespace</option>
        </select>
      </label>
      <div className={styles.field}>
        <span>HTML values</span>
        <label className={styles.inlineCheckbox}>
          <input
            type="checkbox"
            data-testid="import-html-toggle"
            checked={htmlChecked}
            onChange={(event) =>
              onChange({ htmlMode: event.target.checked ? "on" : "off" })
            }
          />
          Values contain HTML
          {options.htmlMode === "auto" ? (
            <span className={styles.hint}>
              {" "}
              (auto-detected: {htmlDetected ? "yes" : "no"})
            </span>
          ) : null}
        </label>
        {options.htmlMode !== "auto" ? (
          <button
            className={styles.linkButton}
            type="button"
            data-testid="import-html-auto"
            onClick={() => onChange({ htmlMode: "auto" })}
          >
            Use auto-detection
          </button>
        ) : null}
      </div>
    </>
  );
}

function ArchiveOptions({
  options,
  onChange,
  canRestore,
}: {
  options: ImportOptionsState;
  onChange: (update: Partial<ImportOptionsState>) => void;
  canRestore: boolean;
}) {
  const visibility = archiveOptionVisibility(options.archiveMode, canRestore);
  return (
    <>
      <label className={styles.field}>
        <span>Import mode</span>
        <select
          data-testid="archive-mode"
          value={options.archiveMode}
          onChange={(event) =>
            onChange({ archiveMode: event.target.value as ArchiveMode })
          }
        >
          <option value="auto">Auto (restore when empty)</option>
          <option value="restore" disabled={!canRestore}>
            Restore (empty library only)
          </option>
          <option value="merge">Merge into this library</option>
        </select>
      </label>
      {visibility.showLearningProgress ? (
        <label className={styles.inlineCheckbox}>
          <input
            type="checkbox"
            data-testid="archive-learning-progress"
            checked={options.includeLearningProgress}
            onChange={(event) =>
              onChange({ includeLearningProgress: event.target.checked })
            }
          />
          Import learning progress (Restore only)
        </label>
      ) : (
        <p className={styles.hint} data-testid="archive-merge-note">
          Merge adds content with fresh cards; learning progress and history
          stay behind.
        </p>
      )}
      {visibility.showMergeConditions ? (
        <>
          <label className={styles.field}>
            <span>Update existing notes</span>
            <select
              data-testid="archive-notes-update"
              value={options.notesUpdate}
              onChange={(event) =>
                onChange({
                  notesUpdate: event.target.value as UpdateCondition,
                })
              }
            >
              <option value="newer">If newer</option>
              <option value="always">Always</option>
              <option value="never">Never</option>
            </select>
          </label>
          <label className={styles.field}>
            <span>Update note types</span>
            <select
              data-testid="archive-note-types-update"
              value={options.noteTypesUpdate}
              onChange={(event) =>
                onChange({
                  noteTypesUpdate: event.target.value as UpdateCondition,
                })
              }
            >
              <option value="newer">If newer</option>
              <option value="always">Always</option>
              <option value="never">Never</option>
            </select>
            <span className={styles.hint}>
              A differing local type is copied and remapped; it is never
              overwritten.
            </span>
          </label>
          <label className={styles.field}>
            <span>Existing notes</span>
            <select
              data-testid="import-existing-notes"
              value={options.existingNotes}
              onChange={(event) =>
                onChange({
                  existingNotes: event.target.value as ExistingNotes,
                })
              }
            >
              <option value="update">Update</option>
              <option value="preserve">Preserve</option>
              <option value="duplicate">Duplicate</option>
            </select>
          </label>
          <label className={styles.field}>
            <span>Match by</span>
            <select
              data-testid="import-match-scope"
              value={options.matchScope}
              onChange={(event) =>
                onChange({ matchScope: event.target.value as MatchScope })
              }
            >
              <option value="notetype">Note type</option>
              <option value="notetype_and_deck">Note type and deck</option>
            </select>
          </label>
        </>
      ) : null}
      <label className={styles.field}>
        <span>Tag all notes</span>
        <input
          data-testid="import-tag-all"
          value={options.tagAll}
          placeholder="tag; another"
          onChange={(event) => onChange({ tagAll: event.target.value })}
        />
      </label>
      <label className={styles.field}>
        <span>Tag updated notes</span>
        <input
          data-testid="import-tag-updated"
          value={options.tagUpdated}
          placeholder="tag; another"
          onChange={(event) => onChange({ tagUpdated: event.target.value })}
        />
      </label>
    </>
  );
}

function UworldOptions({
  inspection,
  noteTypes,
  options,
  onChange,
  retentionError,
}: {
  inspection: FileInspectOut;
  noteTypes: NoteTypeOut[];
  options: ImportOptionsState;
  onChange: (update: Partial<ImportOptionsState>) => void;
  retentionError: string | null;
}) {
  const choices = uworldTypeChoices(inspection);
  const existing = choices.filter((choice) => choice.value !== "embedded");
  const embeddedKey =
    options.uworldTypeMode === "existing" ? options.uworldNoteTypeKey : "";
  const hasSource = uworldHasSourceField(inspection, embeddedKey, noteTypes);

  return (
    <>
      <label className={styles.field}>
        <span>Note type</span>
        <select
          data-testid="uworld-note-type-mode"
          value={options.uworldTypeMode}
          onChange={(event) =>
            onChange({
              uworldTypeMode: event.target.value as UworldTypeMode,
            })
          }
        >
          <option value="embedded">Embedded note type (match or copy)</option>
          <option value="existing" disabled={existing.length === 0}>
            Use an existing Multiple Choice type
          </option>
        </select>
        <span className={styles.hint}>
          The embedded definition is matched exactly; otherwise a safe copy is
          created. A local type is never overwritten.
        </span>
      </label>
      {options.uworldTypeMode === "existing" ? (
        <label className={styles.field}>
          <span>Existing type</span>
          <select
            data-testid="uworld-note-type"
            value={options.uworldNoteTypeKey}
            onChange={(event) =>
              onChange({ uworldNoteTypeKey: event.target.value })
            }
          >
            <option value="">Choose a type</option>
            {existing.map((choice) => (
              <option key={choice.value} value={choice.value}>
                {choice.label}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {hasSource ? (
        <>
          <label className={styles.field}>
            <span>Source</span>
            <input
              data-testid="uworld-source"
              value={options.uworldSource}
              placeholder="UWorld Step 1"
              maxLength={200}
              onChange={(event) =>
                onChange({ uworldSource: event.target.value })
              }
            />
            <span className={styles.hint}>
              Fills empty source fields only. A value already in the record
              wins.
            </span>
          </label>
          <label className={styles.inlineCheckbox}>
            <input
              type="checkbox"
              data-testid="uworld-replace-source"
              checked={options.replaceExistingSource}
              onChange={(event) =>
                onChange({ replaceExistingSource: event.target.checked })
              }
            />
            Replace existing source values
          </label>
        </>
      ) : null}
      {noteOptions(options, onChange, retentionError)}
    </>
  );
}

export function OptionsSection({
  kind,
  inspection,
  noteTypes,
  options,
  onChange,
  canRestore,
  htmlDetected,
  retentionError,
  firstRowHeaderDetected = null,
}: OptionsSectionProps) {
  return (
    <section className={styles.section} data-testid="import-options">
      <div className={styles.sectionHeader}>
        <h2>
          Options{" "}
          <HelpButton
            topic="transfer"
            hint="Behavior settings are remembered for this profile. Destination, tag text, note-type picks, and mappings apply to this run only."
            subject="Import options"
          />
        </h2>
      </div>
      <div className={styles.fieldGrid}>
        {kind === "csv" ? (
          <>
            <CsvOptions
              options={options}
              onChange={onChange}
              htmlDetected={htmlDetected}
              firstRowHeaderDetected={firstRowHeaderDetected}
            />
            {noteOptions(options, onChange, retentionError)}
          </>
        ) : null}
        {kind === "archive" ? (
          <ArchiveOptions
            options={options}
            onChange={onChange}
            canRestore={canRestore}
          />
        ) : null}
        {kind === "fszc" ? (
          <UworldOptions
            inspection={inspection}
            noteTypes={noteTypes}
            options={options}
            onChange={onChange}
            retentionError={retentionError}
          />
        ) : null}
        {kind === "csv" ? (
          <p className={styles.hint}>
            An empty first field is a row error. Priority accepts 1–5;
            retention accepts 90, 90%, or 0.90.
          </p>
        ) : null}
      </div>
    </section>
  );
}
