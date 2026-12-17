---
title: "Assistant"
summary: "The assistant is an optional chat in the right-hand secondary sidebar. It helps you reason about a card, explain an answer, and think through study plans. It…"
status: "Active"
date: "2026-11-13"
---

# Assistant

The assistant is an optional chat in the right-hand secondary sidebar. It helps
you reason about a card, explain an answer, and think through study plans. It
uses a provider key that you supply; the app does not include a model. The
Related notes panel and the AI Inbox have a **?** that opens this guide.

## Open and configure

- Click the secondary-sidebar toggle in the header, or use a **Explain with
  assistant** action from a card.
- Open **Assistant settings** from the avatar button in the chat-history drawer.
- Choose **Anthropic**, **OpenAI**, or **DeepSeek**, paste one API key for that
  provider, and choose the default model (DeepSeek offers V4.1 Flash). Keys stay
  in this browser profile and are sent only to the selected provider. The app
  never stores them on the server.
- Each conversation can override the provider default with the **Model** picker
  above the composer. Conversations and their attached context stay in this
  browser profile.
- Replies render GFM Markdown, including pictures from direct `https://` image
  links. When the assistant has a verified direct image URL, it shows the image
  inline (click it to open the full picture); otherwise it gives clickable page
  links, because web search usually returns pages rather than image files.

## Library access

The assistant starts with no access to your notes. In **Assistant settings**,
**Library access** is off by default and is granted per provider.

- When it is on, the assistant may call read-only tools to search your cards,
  read a note, and list decks, note types, and tags.
- When it is off, no library tools are advertised and no note or card content is
  sent.
- Revoking the permission takes effect on the next message.
- The chat shows a **Library lookups** receipt naming what was read.

## Explain the current card

While reviewing, open the card's **⋯** menu and choose **Explain this card**.
The assistant opens with a prompt and a removable **Current card** chip. It
fetches the note by ID when you send, so the explanation uses the current
content rather than a stale copy. Remove the chip to send without the card.

You can also ask in plain chat without opening the card menu. While a card is
showing in **Review** and **Library access** is on, ask "Explain this question"
or "Explain the answer." The assistant reads the card on demand — its rendered
question, answer, choices, and the note's fields — and shows a **Library
lookups** receipt. The answer is visible to the assistant even before you reveal
it. Nothing is attached to the message, and if no card is showing the assistant
says so.

In **Browse**, select one or more rows and choose **Ask assistant**. The chip
names the selection and includes the active search query; the assistant can look
up the selected notes while library access is on.

If library access is off, the assistant explains how to enable it and attaches
nothing.

## Find related notes

In **Browse**, select exactly one card and choose **Related**. The Related
notes panel shows the notes closest in meaning, with their fields, tags, and a
similarity score. Its **?** opens this guide.

- The index updates in the background while the app is idle. Saving a note
  updates it immediately; imports and larger changes wait for an idle pass or an
  explicit build. Manage it from Browser's View → **Semantic Index…** (or the
  status-bar chip). Edited notes are re-indexed on the next pass.
- The index is a derived cache beside the library, not part of the library or
  its backups. Deleting it loses nothing; rebuild it from the notes.
- The model is multilingual (English, Spanish, Portuguese, and more) and runs on
  this device. It is never sent to a provider. Install it with
  `apps/api/scripts/download_embedding_model.py` (default:
  `data/models/paraphrase-multilingual-MiniLM-L12-v2`, about 470 MB) or place
  `model.onnx` and `tokenizer.json` beside the library under
  `models/paraphrase-multilingual-MiniLM-L12-v2`. Restart the backend after
  installing it, then re-index notes written with a previous model.
- Without the model, the panel says retrieval is off; exact terms, tags, and
  fields still work. The English model from earlier versions is not used once
  this multilingual model is the default.

## External assistant (MCP)

Settings → **External assistant** creates a scoped token for a local MCP client
such as Claude Desktop or Claude Code.

- Choose **Read only** or **Read and propose**. A token can never approve,
  reject, undo, delete, schedule, or change settings. Approval always happens in
  the app's AI Inbox.
- The raw token is shown once. Copy the offered MCP configuration into the
  client's config, replacing `<path-to-fsrs_cards>` with this checkout. The app
  must be running; the bridge stops working when it closes.
- Tokens expire (1–720 hours) and are listed with their last-used time. Revoke
  one at any time; revocation takes effect immediately.
- The bridge reads and drafts through the app; it never opens the library file
  and never logs the token. Content the external client sends to its own model
  is outside the app's receipts, so use a short-lived token and revoke it when
  done.

## Tag a selection or filter

In **Browse**, select one or more cards, or apply a filter and select nothing,
then choose **Ask assistant** and ask it to tag the set.

- The assistant can page through the current selection with `get_selection`; it
  never receives the whole collection in one request.
- It proposes an **add**, **remove**, or **replace** tag change for up to 20 tags
  over the current selection or filter. A filtered scope is capped at 2,000 notes.
- The AI Inbox shows the mode, tag chips, note count, and a sample. Approve to
  apply the batch, or reject it. Undo restores the previous tags while unchanged.
- The reserved `marked` tag is always preserved. Tag edits update the note's
  content hash and revision but never its FSRS state.

## Rewrite a question or explanation

While reviewing, open the card's **⋯** menu and choose **Rewrite for clarity**.
The assistant opens with the card attached and asks for a clearer version.

- With **Propose changes** on, it can call `propose_updates` to draft changed
  field values. Only the fields it passes change; everything else stays as it is.
- The AI Inbox shows a before/after diff of each changed field, plus the model's
  reason. Approve to apply the rewrite, or reject it.
- Approval revalidates the card and compares the note against the version the
  proposal was made from. If you edited the note in between, approval reports a
  conflict instead of overwriting your edit.
- Rewrites never change scheduling: due dates, stability, and review history
  stay exactly as they were. Undo restores the previous field values while the
  note is unchanged. After approval, **Open note** opens the modified note in
  the Notes editor.
- From **Browse**, the rewrite stays inside the selected notes or active filter.

## Add to the note you are editing

While a saved note is open in the **Notes** panel, you can ask about it directly — for
example, "append this to the AI Note field" or "move this explanation into the User Note
field".

- Turn on **Library access** and **Propose changes** for the provider.
- Save the note first if it has unsaved changes, including a note-type change. The
  assistant reads the saved note, so a new field such as **AI Note** must exist there.
- The assistant reads the open note on demand, including its real field names, and drafts
  an update to only the fields you asked about. A **Library lookups** receipt names the
  read.
- The draft waits in the **AI Inbox**; approve it there. Nothing is written directly, and
  field edits never change scheduling.
- The assistant in the Browser's embedded editor has no note context; use Browse's
  **Ask assistant** with the note selected instead.

## Organize decks and move notes

Ask the assistant to group a topic into new decks, or to move the current
selection into an existing deck.

- A **deck proposal** is a reviewable tree. Each row shows the deck's proposed
  path and preset; nested decks sit under their parent. Approval creates the
  decks in one go, parents first. Duplicate names, unknown parents, cycles, and
  a missing preset are shown as problems instead of being created.
- A **move proposal** starts from the current Browse selection, a filter, or
  explicit notes. The AI Inbox shows the destination path, note count, a sample,
  and a warning that the destination deck's preset applies to the moved cards.
- Approving a move changes only which deck the note belongs to and the preset its
  cards follow. Content, tags, review history, and due dates stay the same.
- Undo a move to return each note to its previous deck, while it is still in the
  destination. Undo a deck creation only while the new decks are empty; if you
  have already added notes or subdecks, remove those first.

## Run a bulk job

For a large selection, use a bulk job so the assistant works in visible batches
instead of one huge request.

- In **Browse**, select cards or apply a filter, then choose **Bulk assistant**.
- Describe what each batch should do (for example, which tag to add) and choose
  notes per batch (5–50). The setup shows the estimated provider calls before
  you start.
- **Start** walks the selection in batches. Each batch becomes its own proposal
  in the AI Inbox; the job never approves anything for you. Review and approve
  the batches there.
- **Pause** stops after the current batch; **Resume** continues from the next
  one. **Cancel job** stops the loop and keeps the proposals already created.
- The cursor is saved in this browser profile. Reloading the page or closing the
  assistant panel pauses a running job; resume it from the job card.
- The job requires Library access and Propose changes. At most 2,000 notes are
  covered per job, and the app limits proposal creation to 60 batches per hour.

## Draft new notes (AI Inbox)

Assistant settings has a second consent, **Propose changes**, off by default and
available only after Library access is on.

- While it is on, the assistant can call `propose_notes` to draft new notes.
  Nothing is written until you approve the draft.
- Drafts appear in the **AI Inbox**, grouped by target deck. Open it from the
  inbox icon in the assistant toolbar or the **Open AI Inbox** action on a
  proposal receipt.
- Each draft shows its target deck, fields, validation errors, and duplicate
  warning. **Approve** creates the note and its cards in one batch; **Reject**
  discards it; **Undo** removes notes created by an approved batch while they
  are unchanged.
- Approved notes receive the tag `ai::generated` unless you turn off the
  provenance toggle. The tag lets you review or delete AI-created notes later.
- **Edit the created note** opens the normal Notes editor after approval. A
  draft skipped as a duplicate offers **Open existing note** instead.
  Pre-approval editing is not available yet.

## What it does not do

- It cannot write directly, delete notes or cards, move notes, reschedule, or
  change settings. It can only draft notes, tag changes, and field rewrites that
  you approve in the AI Inbox.
- It cannot approve, reject, or undo a draft for you; those are app actions.
- It cannot run code, read files, or change settings.
- It cannot force a provider web search on a single turn: search is
  model-initiated. Anthropic, OpenAI, and DeepSeek use their server-side search
  tools; DeepSeek V4.1 Flash uses its web tools to search the web and read
  pages. Answers render Markdown links and https images, but an image shows
  inline only when the assistant has a direct `https` image URL; it does not
  upload or attach local images to a reply.
- Conversation history is local to this browser profile and has no sync or
  server backup.

## Troubleshooting

- **The composer is disabled:** add an API key for the selected provider.
- **"Rejected key" or "rate limited":** check the key and the provider account.
- **The assistant cannot see the card:** enable Library access for the provider,
  keep the card showing in Review, then ask about "this card" or use the card's
  **⋯ → Explain this card** action.
- **The assistant cannot see the note you are editing:** save the note, keep it
  open in the Notes panel, and enable Library access and Propose changes. A new
  note field must be saved before the assistant can see it.
- **A reply stops early:** the assistant has a bounded tool loop; ask it to
  continue or narrow the question.
