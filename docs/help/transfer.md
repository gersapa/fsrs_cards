# Import and export

## CSV / TSV

Export writes one row per card. Import is additive: re-importing the same file
adds the notes again, and there is no duplicate check.

Choose the deck and the note type, then map each target field to a CSV header.
The Tags column splits on `;` (so `medicine::cardiology` stays one tag) and the
Priority column accepts 1–5.

## Multiple Choice

Use one column for the question and one column for each choice. A choice cell
begins with its letter and a separator, for example:

```text
front,choice_1,choice_2,choice_3,correct
"Which city is the capital of France?","a. Paris","b. London","c. Berlin","(a)"
```

The letter prefix is optional but, when present, must match the column: the
`choice_1` column uses `a.`, `choice_2` uses `b.`, and so on. The stored choice
text is only the part after the prefix (`Paris`, not `a. Paris`).

The `correct` column accepts one or more choice letters in parentheses:

- `(a)` for the single-answer type.
- `(b)(c)` for a clone whose **Accepts multiple correct answers** note-type
  setting is enabled. The learner must then select every correct choice, and
  only an exact set match counts.

Choices 1 and 2 are required; choices 3–8 may be left empty. A sheet with a
missing or mismatched prefix, a correct letter that points at an empty choice,
or more than one correct letter on a single-answer type reports the row as an
error and skips it.
