---
title: "0062 — External assistant bridge (MCP)"
summary: "The learner wants an outside assistant — Claude Desktop/Code or another MCP client — to read the collection and draft notes without giving that model full…"
status: "Accepted"
date: "2026-11-04"
---

# 0062 — External assistant bridge (MCP)

- **Status:** Accepted (2026-11-04); implementation follows slice A8.
- **Related:** ADR 0059 (broker boundary), ADR 0060 (proposals), ADR 0061 (retrieval),
  ADR 0021 (hosted auth), `REQ-ASSIST-011`, `NFR-ASSIST-001`/`002`.
- **Schema:** new `automation_tokens` table (or a scoped extension of `api_tokens`), schema
  after the proposal migration.

## Context

The learner wants an outside assistant — Claude Desktop/Code or another MCP client — to
read the collection and draft notes without giving that model full access to the library or
the user's session. The current bearer tokens carry no scopes: an `api_tokens` row grants
the whole user API, and the desktop launch token is a single all-or-nothing secret held by
the webview. Neither is suitable for an external process.

Approval must remain a human action in the app. An external client may read and propose,
but it must not be able to approve, undo, delete, or change settings.

## Decision

### Transport

- The bridge is a local **stdio MCP server**. It starts no listener, binds no port, and is
  launched by the MCP client. It calls the loopback FastAPI API over HTTP with a scoped
  token.
- In desktop mode the app is the backend host, so the bridge works only while the app is
  running. It fails closed with a clear error when the app is closed. The app exposes the
  loopback URL and a user-created token through a copyable configuration (or a small
  generated `mcp.json`); the bridge never discovers them from an ambient environment it
  does not control.
- Hosted mode uses the same scoped token over HTTPS. There is no local-only auth bypass.

### Tokens and scopes

- A new `automation_tokens` table, or a scoped extension of `api_tokens`; the plan prefers
  a separate table so existing sessions are untouched. Columns: id, user, name, token hash,
  scopes, expiry, created, last used, revoked.
- Tokens are generated with a recognizable prefix, shown once, stored only as a SHA-256
  hash, and never logged. They expire (default 24 hours, maximum 30 days) and are revocable
  immediately.
- Scopes are `read` and `propose`. `approve` is not a grantable scope. A `read` token
  cannot call proposal endpoints; a `propose` token can create proposals but cannot approve,
  reject, or undo them.
- Endpoints enforce scopes through a `require_scope(...)` dependency. Per-token rate limits
  apply. Every call appends an audit event with the token id, not the secret.
- The desktop launch token and ordinary `api_tokens` never gain these scopes implicitly.

### Tool surface

The bridge exposes the same fixed tools as the built-in assistant:

- read: `search_cards`, `get_note`, `list_decks`, `list_note_types`, `list_tags`,
  `find_related`, `get_selection`, `get_inbox_summary`;
- propose: `propose_notes`, `propose_updates`, `propose_tags`, `propose_moves`.

It does not expose approve, reject, undo, delete, settings, scheduling, code, filesystem,
raw SQL, or arbitrary HTTP. Tool results are untrusted data; note content cannot change
permissions or trigger a write. The schemas and validation are shared with the in-app
assistant; the bridge does not duplicate business logic.

### Approval and audit

- The external client receives a proposal receipt and can tell the learner to review the AI
  Inbox. It cannot poll or force approval.
- The app remains the only approval surface. An approval records the human session, the
  proposal, and the resulting ids; a bridge-created proposal records the token id and
  provider/model metadata supplied by the client.
- Revoking a token stops new calls immediately. Pending proposals remain reviewable.

### Packaging and configuration

- The bridge is a second entry point (a small Python module for development, and a packaged
  executable or documented `uv run` command for end users). The desktop bundle must not
  require the user to install a separate Python runtime.
- Client configuration examples for Claude Desktop/Code are documented. The token is stored
  in the client's own secret store or a permission-restricted file, never in the repository
  and never in a log.

## Consequences

- A new auth path and table; no change to existing session or launch-token behavior.
- External tools can read library content and create proposals. Note content can leave the
  device through the external client's own model, which is outside the app's consent
  receipt; the documentation must state that clearly and the token must be scoped and
  short-lived.
- The bridge is unavailable while the desktop app is closed; this is intentional, because
  the app is the only writer and approver.
- The tool surface can grow with later proposal kinds without changing the bridge's
  security model. Any approve/undo or destructive tool requires a new ADR superseding
  ADR 0059/0062.
- Tests cover token hashing, scopes, expiry, revocation, rate limits, endpoint enforcement,
  MCP tool mapping, audit, and a scripted stdio client.
