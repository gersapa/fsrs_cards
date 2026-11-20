---
title: "Capture shortcuts"
summary: "Type ==answer|hint== for a cloze and question::answer for two fields in Fast Add and the note editor."
status: "Active"
date: "2026-11-20"
---

# Capture shortcuts

Fast Add and the note editor accept two shortcuts in the question/front field of a Basic or
Cloze note. They are on by default and can be turned off in **Settings → Study → Capture
shortcuts**. Multiple Choice and Image Occlusion fields are not interpreted.

**Where to find it.** Fast Add shows a one-line tip under the answer field; its header `?`
opens [Fast Add](fast-add.md), which links back here. The note editor has a `?` beside the
field status line that opens this page. The Settings block has its own `?` as well.

## Cloze sugar

Write `==answer==` or `==answer|hint==`:

```text
Main color of the Peruvian flag is ==red|basic color==
```

This becomes the native cloze text:

```text
Main color of the Peruvian flag is {{c1::red::basic color}}
```

The review question shows `[basic color]`, exactly like a cloze hint typed by hand. Use
`==answer==` for no hint. Several pairs become `c1`, `c2`, and so on after the highest
existing deletion.

When the answer field is empty and a Cloze note type is available, a Basic note switches to
Cloze as soon as the closing `==` is typed. The switch shows an **Undo** link. The built-in
Cloze type is used when present; another cloze type is used only if it is the current type
or the only cloze type available.

The switch is not automatic when:

- you chose the note type yourself in Fast Add (the notice offers **Switch to Cloze**);
- the note already exists in the editor (choose Cloze in the note type picker instead);
- the answer field already has text (the shortcut stays literal);
- no Cloze note type is available.

## Question and answer split

Write `question::answer`:

```text
Main color of the Peruvian flag is red::blue
```

The first `::` splits the value into the first two fields. In Fast Add that is the question
and answer boxes; in the editor it is the first two fields of the current type. The split
runs when you paste text or when you save, not on every keystroke, so typing an answer that
contains `::` is not interrupted.

For a multiline note, put `::` on its own line:

```text
this is a multiline
second multiline
third multiline
how many multilines are there?
::
four
```

The text before the line becomes the front and the text after it becomes the back.

## What is left alone

Both shortcuts ignore:

- existing `{{c1::…}}` markers;
- inline code and fenced code blocks;
- Markdown links, images, autolinks, and URLs;
- IPv6 literals;
- an escaped marker: `\==` or `\::`.

A run of three or more colons (`:::`) is not a separator. If a cloze pair and a `::`
separator appear in the same value, the cloze pair wins and the `::` stays literal.

The raw `==` and `::` forms are never stored. The fields keep the native cloze marker and
the ordinary two-field content, so export, import, templates, and review are unchanged.
