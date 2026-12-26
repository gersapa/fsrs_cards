import { describe, expect, it, vi } from "vitest";

import { createFsrsCardsClient, FsrsCardsApiError } from "../src/client";

describe("createFsrsCardsClient", () => {
  it("fetches health through the configured base URL", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          status: "ok",
          database: "ok",
          fsrs_core_version: "0.1.0",
          library_file: "data/library.sqlite",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const client = createFsrsCardsClient({
      baseUrl: "http://127.0.0.1:8000",
      fetch: fetchMock as unknown as typeof fetch,
    });

    const health = await client.getHealth();

    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8000/health",
      expect.objectContaining({ headers: { Accept: "application/json" } }),
    );
    expect(health.fsrs_core_version).toBe("0.1.0");
  });

  it("maps the error envelope to FsrsCardsApiError", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ error: { code: "database_unavailable", message: "No database." } }), {
        status: 503,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const client = createFsrsCardsClient({ fetch: fetchMock as unknown as typeof fetch });

    await expect(client.getHealth()).rejects.toMatchObject({
      name: "FsrsCardsApiError",
      status: 503,
      code: "database_unavailable",
    });
    await expect(client.getHealth()).rejects.toBeInstanceOf(FsrsCardsApiError);
  });

  it("posts JSON and returns the parsed note", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          note_id: "note-1",
          note_type: "basic",
          deck_id: "deck-1",
          fields: { front: "Q", back: "A" },
          options: [],
          tags: [],
          cards: [],
          created_at: "2026-10-30T09:00:00Z",
          updated_at: "2026-10-30T09:00:00Z",
        }),
        { status: 201, headers: { "Content-Type": "application/json" } },
      ),
    );
    const client = createFsrsCardsClient({
      fetch: fetchMock as unknown as typeof fetch,
    });

    const note = await client.createNote({
      note_type: "basic",
      deck_id: "deck-1",
      fields: { front: "Q", back: "A" },
      importance_tier: "c",
    });

    expect(note.note_id).toBe("note-1");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/notes",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          note_type: "basic",
          deck_id: "deck-1",
          fields: { front: "Q", back: "A" },
          importance_tier: "c",
        }),
      }),
    );
  });

  it("posts simulation forecasts and retention requests", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const client = createFsrsCardsClient({
      fetch: fetchMock as unknown as typeof fetch,
    });

    await client.simulationForecast({
      horizon_days: 30,
      ratings: "good",
      method: "schedule",
      seed: 42,
      replicates: 1,
      deck_id: null,
      query: "",
      max_reviews_per_day: null,
      max_seconds_per_day: null,
    });
    await client.simulationRetention({
      retentions: [0.8, 0.9],
      horizon_days: 90,
      ratings: "profile",
      seed: 7,
      replicates: 1,
      deck_id: null,
      query: "",
      max_reviews_per_day: 200,
      max_seconds_per_day: 1800,
    });

    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "/api/v1/simulation/forecast",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          horizon_days: 30,
          ratings: "good",
          method: "schedule",
          seed: 42,
          replicates: 1,
          deck_id: null,
          query: "",
          max_reviews_per_day: null,
          max_seconds_per_day: null,
        }),
      }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/v1/simulation/retention",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          retentions: [0.8, 0.9],
          horizon_days: 90,
          ratings: "profile",
          seed: 7,
          replicates: 1,
          deck_id: null,
          query: "",
          max_reviews_per_day: 200,
          max_seconds_per_day: 1800,
        }),
      }),
    );
  });

  it("fetches deck roll-up ownership counts", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify([
          {
            deck_id: "deck-1",
            new: 2,
            learn: 3,
            due: 4,
            total: 10,
            mature: 5,
            young: 5,
          },
        ]),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const client = createFsrsCardsClient({
      fetch: fetchMock as unknown as typeof fetch,
    });

    const counts = await client.getDeckCounts();

    expect(counts[0]).toEqual({
      deck_id: "deck-1",
      new: 2,
      learn: 3,
      due: 4,
      total: 10,
      mature: 5,
      young: 5,
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/decks/counts",
      expect.objectContaining({ headers: { Accept: "application/json" } }),
    );
  });

  it("moves decks with an explicit parent and position", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          deck_id: "deck-1",
          parent_id: null,
          name: "Deck",
          preset_id: "preset-1",
          retention_override: null,
          position: 1,
          created_at: "2026-11-01T00:00:00Z",
          updated_at: "2026-11-01T00:00:00Z",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const client = createFsrsCardsClient({
      fetch: fetchMock as unknown as typeof fetch,
    });

    await client.moveDeck("deck-1", { parent_id: null, position: 1 });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/decks/deck-1/move",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ parent_id: null, position: 1 }),
      }),
    );
  });

  it("supports 204 responses and query parameters", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/v1/notes/note-1")) {
        return new Response(null, { status: 204 });
      }
      return new Response(JSON.stringify({ items: [], next_cursor: null }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    const client = createFsrsCardsClient({
      fetch: fetchMock as unknown as typeof fetch,
    });

    await expect(client.deleteNote("note-1")).resolves.toBeUndefined();
    const page = await client.listNotes({ deckId: "deck-1", limit: 25 });
    expect(page.items).toEqual([]);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/notes?deck_id=deck-1&limit=25",
      expect.objectContaining({ headers: { Accept: "application/json" } }),
    );
  });

  it("searches the card browser with query, sort, and paging", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({ total: 0, offset: 20, limit: 50, items: [] }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const client = createFsrsCardsClient({
      fetch: fetchMock as unknown as typeof fetch,
    });

    const page = await client.searchBrowserCards({
      query: "tag:geo is:due",
      sort: "due",
      direction: "desc",
      limit: 50,
      offset: 20,
    });

    const params = new URLSearchParams({
      query: "tag:geo is:due",
      sort: "due",
      direction: "desc",
      limit: "50",
      offset: "20",
    });
    expect(page.total).toBe(0);
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/v1/browser/cards?${params.toString()}`,
      expect.objectContaining({ headers: { Accept: "application/json" } }),
    );
  });

  it("scans the card browser for duplicate notes", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          scanned: 0,
          group_count: 0,
          duplicate_note_count: 0,
          truncated: false,
          groups: [],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const client = createFsrsCardsClient({
      fetch: fetchMock as unknown as typeof fetch,
    });

    const scan = await client.findBrowserDuplicates({
      noteTypeId: "type-1",
      field: "question_id",
      limit: 20,
      memberLimit: 5,
    });

    const params = new URLSearchParams({
      note_type_id: "type-1",
      field: "question_id",
      limit: "20",
      member_limit: "5",
    });
    expect(scan.group_count).toBe(0);
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/v1/browser/duplicates?${params.toString()}`,
      expect.objectContaining({ headers: { Accept: "application/json" } }),
    );
  });

  it("requests case-sensitive browser matching when asked", async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL) =>
      new Response(
        JSON.stringify({ total: 0, offset: 0, limit: 100, items: [] }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const client = createFsrsCardsClient({
      fetch: fetchMock as unknown as typeof fetch,
    });

    await client.searchBrowserCards({ query: "Paris", caseSensitive: true });

    const url = String(fetchMock.mock.calls[0][0]);
    expect(url).toContain("case_sensitive=true");
  });

  it("serializes an RSD scope on browser and counts requests", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const body = url.includes("/browser/counts")
        ? { flags: {}, states: {}, today: {}, decks: {}, note_types: {} }
        : { total: 0, offset: 0, limit: 100, items: [] };
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    const client = createFsrsCardsClient({
      fetch: fetchMock as unknown as typeof fetch,
    });

    await client.searchBrowserCards({
      query: "tag:geo",
      rsd: { date: "2026-12-01", min: 0.4, max: 0.9, mode: "exclude" },
    });
    const cardsUrl = String(fetchMock.mock.calls[0][0]);
    expect(cardsUrl).toContain("rsd_date=2026-12-01");
    expect(cardsUrl).toContain("rsd_min=0.4");
    expect(cardsUrl).toContain("rsd_max=0.9");
    expect(cardsUrl).toContain("rsd_mode=exclude");

    await client.getBrowserCounts({
      query: "tag:geo",
      caseSensitive: true,
      rsd: { date: "2026-12-01", min: 0.5 },
    });
    const countsUrl = String(fetchMock.mock.calls[1][0]);
    expect(countsUrl).toContain("/v1/browser/counts?");
    expect(countsUrl).toContain("query=tag%3Ageo");
    expect(countsUrl).toContain("case_sensitive=true");
    expect(countsUrl).toContain("rsd_date=2026-12-01");
    expect(countsUrl).toContain("rsd_min=0.5");
    expect(countsUrl).not.toContain("rsd_max=");
  });

  it("carries an RSD condition in an export search scope", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ format_version: 2 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const client = createFsrsCardsClient({
      fetch: fetchMock as unknown as typeof fetch,
    });

    await client.exportJson({
      scope: {
        kind: "search",
        query: "",
        rsd: { target_date: "2026-12-01", min: 0.4, mode: "include" },
      },
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/export/json",
      expect.objectContaining({
        body: JSON.stringify({
          scope: {
            kind: "search",
            query: "",
            rsd: { target_date: "2026-12-01", min: 0.4, mode: "include" },
          },
        }),
      }),
    );
  });

  it("forwards an abort signal to the browser request", async () => {
    const controller = new AbortController();
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({ total: 0, offset: 0, limit: 100, items: [] }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const client = createFsrsCardsClient({
      fetch: fetchMock as unknown as typeof fetch,
    });

    await client.searchBrowserCards({ query: "casa", signal: controller.signal });

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/v1/browser/cards?"),
      expect.objectContaining({ signal: controller.signal }),
    );
  });

  it("rejects an aborted browser request", async () => {
    const controller = new AbortController();
    const fetchMock = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        }),
    );
    const client = createFsrsCardsClient({
      fetch: fetchMock as unknown as typeof fetch,
    });

    const pending = client.searchBrowserCards({
      query: "casa",
      signal: controller.signal,
    });
    controller.abort();

    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  });

  it("starts sessions and requests statistics ranges", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/v1/stats/summary")) {
        return new Response(JSON.stringify({ retention: { total: 0 } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(
        JSON.stringify({
          session: { session_id: "session-1", status: "active" },
          counts: { planned: 0, reviewed: 0, skipped: 0, remaining: 0 },
          items: [],
          next_item_id: null,
        }),
        { status: 201, headers: { "Content-Type": "application/json" } },
      );
    });
    const client = createFsrsCardsClient({
      fetch: fetchMock as unknown as typeof fetch,
    });

    const state = await client.startSession({
      filtered: false,
      target_count: 10,
      allow_ahead: false,
      start_ahead: false,
      ahead_horizon_days: 1,
    });
    expect(state.session.session_id).toBe("session-1");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/sessions",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          filtered: false,
          target_count: 10,
          allow_ahead: false,
          start_ahead: false,
          ahead_horizon_days: 1,
        }),
      }),
    );

    await client.getStatsSummary({ fromDay: "2026-10-01" });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/stats/summary?from_day=2026-10-01",
      expect.objectContaining({ headers: { Accept: "application/json" } }),
    );
  });

  it("requests the review stream with deck scope", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          as_of: "2026-11-02T09:00:00Z",
          counts: { learning: 0, review: 0, new: 0, total: 0 },
          items: [],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const client = createFsrsCardsClient({
      fetch: fetchMock as unknown as typeof fetch,
    });

    await client.getReviewQueue({ deckId: "deck-1", includeNew: false });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/review/queue?deck_id=deck-1&include_new=false",
      expect.objectContaining({ headers: { Accept: "application/json" } }),
    );

    await client.getReviewQueue();
    expect(fetchMock).toHaveBeenLastCalledWith(
      "/api/v1/review/queue",
      expect.objectContaining({ headers: { Accept: "application/json" } }),
    );
  });

  it("posts an ad-hoc queue and a cram grade", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({}), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const client = createFsrsCardsClient({
      fetch: fetchMock as unknown as typeof fetch,
    });

    await client.getAdHocReviewQueue({
      mode: "forced",
      scope: { card_ids: ["card-1"], include_new: true, include_subdecks: true },
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/review/queue",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          mode: "forced",
          scope: { card_ids: ["card-1"], include_new: true, include_subdecks: true },
        }),
      }),
    );

    await client.gradeCram({ card_id: "card-1", rating: 3 });
    expect(fetchMock).toHaveBeenLastCalledWith(
      "/api/v1/reviews/cram",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ card_id: "card-1", rating: 3 }),
      }),
    );
  });

  it("sends the forced-review limit bypass", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({}), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const client = createFsrsCardsClient({
      fetch: fetchMock as unknown as typeof fetch,
    });

    await client.submitReview({
      session_id: null,
      card_id: "card-1",
      rating: 3,
      bypass_limits: true,
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/reviews",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          session_id: null,
          card_id: "card-1",
          rating: 3,
          bypass_limits: true,
        }),
      }),
    );
  });

  it("submits a review and serves a presentation without a session", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({}), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const client = createFsrsCardsClient({
      fetch: fetchMock as unknown as typeof fetch,
    });

    await client.submitReview({
      session_id: null,
      card_id: "card-1",
      rating: 3,
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/reviews",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          session_id: null,
          card_id: "card-1",
          rating: 3,
        }),
      }),
    );

    await client.servePresentation({ card_id: "card-1", session_id: null });
    expect(fetchMock).toHaveBeenLastCalledWith(
      "/api/v1/presentations",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ card_id: "card-1", session_id: null }),
      }),
    );
  });

  it("exports CSV text and calls the import endpoints", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/v1/export/json")) {
        return new Response(
          JSON.stringify({
            format: "fsrs-cards",
            format_version: 2,
            notes: [],
          }),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          },
        );
      }
      if (url.includes("/v1/export/csv")) {
        return new Response("note_guid\n", {
          status: 200,
          headers: { "Content-Type": "text/csv" },
        });
      }
      if (url.includes("/v1/import/inspect")) {
        return new Response(
          JSON.stringify({
            format: "csv",
            delimiter: "\t",
            delimiter_guessed: true,
            has_header: true,
            column_count: 1,
            columns: [],
            preview: [],
            data_row_count: 0,
            blank_row_count: 0,
            warnings: [],
          }),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          },
        );
      }
      return new Response(
        JSON.stringify({
          format: url.includes("library-json")
            ? "library-json"
            : "csv",
          added: 2,
          updated: 0,
          unchanged: 0,
          ignored: 0,
          skipped: 0,
          total_rows: 2,
          counts: { notes: 2, cards: 2 },
          errors: [],
          errors_total: 0,
          errors_truncated: false,
          warnings: [],
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      );
    });
    const client = createFsrsCardsClient({
      fetch: fetchMock as unknown as typeof fetch,
    });

    const csv = await client.exportCsv({
      scope: { kind: "deck", deck_id: "deck-1" },
      noteType: "basic",
      delimiter: "\t",
    });
    expect(csv).toContain("note_guid");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/export/csv",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          scope: { kind: "deck", deck_id: "deck-1" },
          note_type: "basic",
          delimiter: "\t",
          format: "qa",
          include_guid: true,
        }),
      }),
    );

    const scopedJson = await client.exportJson({
      scope: { kind: "notes", note_guids: ["guid-1"] },
    });
    expect(scopedJson.format_version).toBe(2);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/export/json",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          scope: { kind: "notes", note_guids: ["guid-1"] },
        }),
      }),
    );

    await client.exportCsv({
      scope: { kind: "search", query: "tag:pharm" },
      noteType: "basic",
      delimiter: "\t",
      format: "simple",
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/export/csv",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          scope: { kind: "search", query: "tag:pharm" },
          note_type: "basic",
          delimiter: "\t",
          format: "simple",
          include_guid: true,
        }),
      }),
    );

    const inspection = await client.inspectImport({
      content: "front\tback\nQ\tA\n",
      note_type: "basic",
    });
    expect(inspection.format).toBe("csv");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/import/inspect",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          content: "front\tback\nQ\tA\n",
          note_type: "basic",
        }),
      }),
    );

    const report = await client.importCsv({
      content: "front\tback\nQ\tA\n",
      note_type: "basic",
      deck_id: "deck-1",
      create_missing_decks: true,
      field_columns: [0, 1],
      existing_notes: "update",
      match_scope: "notetype",
      default_importance: "c",
      single_transaction: true,
    });
    expect(report.added).toBe(2);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/import/csv",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          content: "front\tback\nQ\tA\n",
          note_type: "basic",
          deck_id: "deck-1",
          create_missing_decks: true,
          field_columns: [0, 1],
          existing_notes: "update",
          match_scope: "notetype",
          default_importance: "c",
          single_transaction: true,
        }),
      }),
    );

    await client.importLibraryJson({
      content: "{}",
      mode: "auto",
      existing_notes: "update",
      match_scope: "notetype",
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/import/library-json",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("inspects files and reads stored import reports", async () => {
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, _init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith("/v1/import/inspect/file")) {
          return new Response(
            JSON.stringify({
              format: "csv",
              delimiter: "\t",
              delimiter_guessed: false,
              has_header: true,
              column_count: 2,
              columns: [],
              preview: [],
              data_row_count: 1,
              blank_row_count: 0,
              warnings: [],
              header: null,
            }),
            {
              status: 200,
              headers: { "Content-Type": "application/json" },
            },
          );
        }
        if (url.endsWith("/log.csv")) {
          return new Response("row,action\n", {
            status: 200,
            headers: { "Content-Type": "text/csv" },
          });
        }
        if (url.includes("/v1/import/reports/")) {
          return new Response(
            JSON.stringify({
              format: "csv",
              added: 1,
              updated: 0,
              unchanged: 0,
              ignored: 0,
              skipped: 0,
              total_rows: 1,
              cancelled: false,
              rolled_back: false,
              counts: {},
              errors: [],
              errors_total: 0,
              errors_truncated: false,
              warnings: [],
            }),
            {
              status: 200,
              headers: { "Content-Type": "application/json" },
            },
          );
        }
        throw new Error(`unexpected request ${url}`);
      },
    );
    const client = createFsrsCardsClient({
      fetch: fetchMock as unknown as typeof fetch,
    });

    const file = new File(["front,back\nQ,A\n"], "notes.csv", {
      type: "text/csv",
    });
    const inspection = await client.inspectImportFile(file, {
      noteType: "basic",
      hasHeader: true,
    });
    expect(inspection.format).toBe("csv");
    const request = fetchMock.mock.calls[0]?.[1] as RequestInit | undefined;
    const form = request?.body as FormData;
    expect(form.get("note_type")).toBe("basic");
    expect(form.get("has_header")).toBe("true");

    const report = await client.getImportReport("a".repeat(32));
    expect(report.added).toBe(1);
    expect(fetchMock.mock.calls[1]?.[0]).toBe(
      `/api/v1/import/reports/${"a".repeat(32)}`,
    );

    const log = await client.getImportReportLog("a".repeat(32));
    expect(log).toContain("row,action");
  });

  it("sends the configured bearer token on JSON and text requests", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) =>
      String(input).includes("/v1/export/csv")
        ? new Response("note_id\n", { status: 200 })
        : new Response(JSON.stringify([]), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
    );
    const client = createFsrsCardsClient({
      baseUrl: "http://127.0.0.1:43123",
      fetch: fetchMock as unknown as typeof fetch,
      authToken: "launch-token",
    });

    await client.listDecks();
    expect(fetchMock).toHaveBeenLastCalledWith(
      "http://127.0.0.1:43123/v1/decks",
      expect.objectContaining({
        headers: {
          Accept: "application/json",
          Authorization: "Bearer launch-token",
        },
      }),
    );

    await client.exportCsv({ scope: { kind: "collection" } });
    expect(fetchMock).toHaveBeenLastCalledWith(
      "http://127.0.0.1:43123/v1/export/csv",
      expect.objectContaining({
        method: "POST",
        headers: {
          Accept: "text/csv, text/tab-separated-values",
          Authorization: "Bearer launch-token",
          "Content-Type": "application/json",
        },
      }),
    );
  });

  it("omits the Authorization header without a token", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify([]), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const client = createFsrsCardsClient({
      fetch: fetchMock as unknown as typeof fetch,
    });

    await client.listDecks();

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/decks",
      expect.objectContaining({ headers: { Accept: "application/json" } }),
    );
  });

  it("logs in and logs out through the auth endpoints", async () => {
    const token = {
      access_token: "token-1",
      token_type: "bearer",
      expires_at: "2026-11-30T09:00:00Z",
      user: {
        user_id: "5c2b4d24-5a0d-4d2e-8b0f-8b1f4f6f2a10",
        display_name: "Learner",
        email: "learner@example.com",
        is_local: false,
      },
    };
    const fetchMock = vi.fn(async (input: RequestInfo | URL) =>
      String(input).endsWith("/v1/auth/logout")
        ? new Response(null, { status: 204 })
        : new Response(JSON.stringify(token), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
    );
    const client = createFsrsCardsClient({
      baseUrl: "http://127.0.0.1:8000",
      fetch: fetchMock as unknown as typeof fetch,
    });

    const result = await client.login({
      email: "learner@example.com",
      password: "correct horse battery staple",
    });
    expect(result.access_token).toBe("token-1");
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8000/v1/auth/login",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          email: "learner@example.com",
          password: "correct horse battery staple",
        }),
      }),
    );

    await expect(client.logout()).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenLastCalledWith(
      "http://127.0.0.1:8000/v1/auth/logout",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("notifies the unauthorized handler only for token-bearing 401s", async () => {
    const unauthorized = new Response(
      JSON.stringify({ error: { code: "unauthorized", message: "No." } }),
      { status: 401, headers: { "Content-Type": "application/json" } },
    );
    const onUnauthorized = vi.fn();
    const withToken = createFsrsCardsClient({
      authToken: "expired",
      fetch: vi.fn(async () => unauthorized.clone()) as unknown as typeof fetch,
      onUnauthorized,
    });

    await expect(withToken.me()).rejects.toMatchObject({ status: 401 });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    expect(onUnauthorized.mock.calls[0]?.[0]).toMatchObject({
      name: "FsrsCardsApiError",
      status: 401,
    });

    const anonymous = createFsrsCardsClient({
      fetch: vi.fn(async () => unauthorized.clone()) as unknown as typeof fetch,
      onUnauthorized,
    });
    await expect(anonymous.login({ email: "a@example.com", password: "x" })).rejects.toMatchObject({
      status: 401,
    });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it("lists and creates backups", async () => {
    const entry = {
      name: "library-20261031-090000-manual.sqlite",
      reason: "manual",
      created_at: "2026-10-31T09:00:00Z",
      size_bytes: 4096,
      schema_version: 8,
    };
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) =>
        init?.method === "POST"
          ? new Response(JSON.stringify(entry), {
              status: 201,
              headers: { "Content-Type": "application/json" },
            })
          : new Response(
              JSON.stringify({
                supported: true,
                library_path: "C:/library.sqlite",
                backup_dir: "C:/backups",
                backups: [entry],
              }),
              { status: 200, headers: { "Content-Type": "application/json" } },
            ),
    );
    const client = createFsrsCardsClient({
      baseUrl: "http://127.0.0.1:8000",
      fetch: fetchMock as unknown as typeof fetch,
    });

    const listing = await client.listBackups();
    expect(listing.supported).toBe(true);
    expect(listing.backups[0]?.name).toBe(entry.name);
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8000/v1/maintenance/backups",
      expect.anything(),
    );

    const created = await client.createBackup({ reason: "manual" });
    expect(created.name).toBe(entry.name);
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8000/v1/maintenance/backups",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ reason: "manual" }),
      }),
    );
  });

  it("reads and writes backup settings and portable copies", async () => {
    const settings = {
      directory: "D:/Backups",
      auto_interval_minutes: 30,
      recent_count: 10,
      daily_count: 7,
      weekly_count: 4,
      monthly_count: 6,
      directory_available: true,
    };
    const update = {
      ...settings,
      backup_dir: "D:/Backups",
      pruned_count: 2,
    };
    const exported = {
      name: "my-library.sqlite",
      path: "D:/Copies/my-library.sqlite",
      size_bytes: 4096,
      schema_version: 38,
      media_size_bytes: 2048,
    };
    const validation = {
      path: "D:/Copies/my-library.sqlite",
      valid: true,
      error: null,
      schema_version: 38,
      size_bytes: 4096,
      media_size_bytes: 2048,
    };
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const body = url.endsWith("/settings")
          ? init?.method === "PUT"
            ? update
            : settings
          : url.endsWith("/export")
            ? exported
            : validation;
        return new Response(JSON.stringify(body), {
          status: init?.method === "POST" ? 201 : 200,
          headers: { "Content-Type": "application/json" },
        });
      },
    );
    const client = createFsrsCardsClient({
      baseUrl: "http://127.0.0.1:8000",
      fetch: fetchMock as unknown as typeof fetch,
    });

    expect(await client.getBackupSettings()).toEqual(settings);
    const saved = await client.updateBackupSettings({
      directory: "D:/Backups",
      auto_interval_minutes: 30,
      recent_count: 10,
      daily_count: 7,
      weekly_count: 4,
      monthly_count: 6,
    });
    expect(saved).toEqual(update);
    expect(
      await client.exportBackup({
        destination: "D:/Copies/my-library.sqlite",
        overwrite: true,
        mode: "exact",
      }),
    ).toEqual(exported);
    expect(
      await client.validateBackup({ path: "D:/Copies/my-library.sqlite" }),
    ).toEqual(validation);

    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8000/v1/maintenance/backups/settings",
      expect.objectContaining({
        method: "PUT",
        body: JSON.stringify({
          directory: "D:/Backups",
          auto_interval_minutes: 30,
          recent_count: 10,
          daily_count: 7,
          weekly_count: 4,
          monthly_count: 6,
        }),
      }),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8000/v1/maintenance/backups/export",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          destination: "D:/Copies/my-library.sqlite",
          overwrite: true,
          mode: "exact",
        }),
      }),
    );
  });

  it("reads, updates, and snoozes the external reminder", async () => {
    const base = {
      supported: true,
      settings: {
        enabled: true,
        amount: 1,
        unit: "weeks",
        default_directory: null,
        default_directory_available: true,
      },
      status: {
        started_at: "2026-11-11T10:00:00Z",
        last_external_export_at: null,
        snoozed_until: null,
        next_due_at: "2026-11-18T10:00:00Z",
        is_due: false,
        snooze_days: 1,
      },
    };
    const updated = {
      ...base,
      settings: { ...base.settings, enabled: false },
    };
    const snoozed = {
      ...base,
      status: {
        ...base.status,
        is_due: false,
        snoozed_until: "2026-11-19T10:00:00Z",
        next_due_at: "2026-11-19T10:00:00Z",
      },
    };
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        const body = url.endsWith("/snooze")
          ? snoozed
          : method === "PATCH"
            ? updated
            : base;
        return new Response(JSON.stringify(body), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      },
    );
    const client = createFsrsCardsClient({
      baseUrl: "http://127.0.0.1:8000",
      fetch: fetchMock as unknown as typeof fetch,
    });

    expect(await client.getExternalReminder()).toEqual(base);
    expect(
      await client.updateExternalReminder({ enabled: false }),
    ).toEqual(updated);
    expect(await client.snoozeExternalReminder()).toEqual(snoozed);

    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8000/v1/maintenance/backups/reminder",
      expect.objectContaining({
        method: "PATCH",
        body: JSON.stringify({ enabled: false }),
      }),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8000/v1/maintenance/backups/reminder/snooze",
      expect.objectContaining({ method: "POST" }),
    );
  });
});

describe("fszc import", () => {
  it("sends the container and import options as multipart", async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        calls.push({ url: String(input), init });
        if (String(input).endsWith("/inspect")) {
          return new Response(
            JSON.stringify({
              format: "fszc",
              format_version: 1,
              note_type_hint: "Uworld tests",
              record_count: 1,
              media_count: 0,
              media_bytes: 0,
              container_size: 100,
              field_names: ["front"],
              note_types: [],
              samples: [],
              warnings: [],
              errors: [],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(
          JSON.stringify({
            format: "fszc",
            added: 1,
            updated: 0,
            unchanged: 0,
            ignored: 0,
            skipped: 0,
            total_rows: 1,
            counts: { records: 1 },
            errors: [],
            errors_total: 0,
            errors_truncated: false,
            warnings: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      },
    );
    const client = createFsrsCardsClient({
      baseUrl: "http://127.0.0.1:8000",
      fetch: fetchMock as unknown as typeof fetch,
    });
    const file = new File([new Uint8Array([1, 2, 3])], "set.fszc");

    const preview = await client.inspectFszc(file);
    expect(preview.format).toBe("fszc");
    const report = await client.importFszc(file, {
      note_type: "uw",
      deck_id: "deck-1",
    });
    expect(report.added).toBe(1);

    expect(calls[0].url).toBe(
      "http://127.0.0.1:8000/v1/import/fszc/inspect",
    );
    expect(calls[1].url).toBe("http://127.0.0.1:8000/v1/import/fszc");
    expect(calls[0].init?.body).toBeInstanceOf(FormData);
    const form = calls[1].init?.body as FormData;
    expect(form.get("options")).toBe(
      JSON.stringify({ note_type: "uw", deck_id: "deck-1" }),
    );
    expect((form.get("file") as File).name).toBe("set.fszc");
  });
});

describe("media methods", () => {
  const media = {
    media_id: "018f0000-0000-7000-8000-000000000001",
    original_name: "pixel.png",
    mime_type: "image/png",
    kind: "image",
    byte_size: 3,
    width: 1,
    height: 1,
    created_at: "2026-11-09T10:00:00Z",
  };

  it("uploads a file as multipart without overriding the content type", async () => {
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        expect(init?.method).toBe("POST");
        expect(init?.body).toBeInstanceOf(FormData);
        const headers = new Headers(init?.headers);
        expect(headers.get("Authorization")).toBe("Bearer secret");
        expect(headers.get("Content-Type")).toBeNull();
        return new Response(JSON.stringify(media), {
          status: 201,
          headers: { "Content-Type": "application/json" },
        });
      },
    );
    const client = createFsrsCardsClient({
      baseUrl: "http://127.0.0.1:8000",
      authToken: "secret",
      fetch: fetchMock as unknown as typeof fetch,
    });

    const result = await client.uploadMedia(
      new File([new Uint8Array([1, 2, 3])], "pixel.png", {
        type: "image/png",
      }),
    );

    expect(result.media_id).toBe(media.media_id);
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8000/v1/media",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("fetches image bytes as a blob and deletes media", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith("/content")) {
        return new Response(new Uint8Array([1, 2, 3]), {
          status: 200,
          headers: { "Content-Type": "image/png" },
        });
      }
      return new Response(null, { status: 204 });
    });
    const client = createFsrsCardsClient({
      baseUrl: "http://127.0.0.1:8000",
      fetch: fetchMock as unknown as typeof fetch,
    });

    const blob = await client.getMediaContent(media.media_id);
    expect(blob.size).toBe(3);
    await expect(client.deleteMedia(media.media_id)).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledWith(
      `http://127.0.0.1:8000/v1/media/${media.media_id}`,
      expect.objectContaining({ method: "DELETE" }),
    );
  });

  it("maps blob errors to the API error", async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            error: { code: "not_found", message: "Image not found." },
          }),
          { status: 404, headers: { "Content-Type": "application/json" } },
        ),
    );
    const client = createFsrsCardsClient({
      fetch: fetchMock as unknown as typeof fetch,
    });

    await expect(client.getMediaContent("missing")).rejects.toMatchObject({
      status: 404,
      code: "not_found",
    });
  });

  it("posts pronunciation text and returns a WAV blob", async () => {
    const fetchMock = vi.fn(async () => {
      return new Response(new Uint8Array([82, 73, 70, 70]), {
        status: 200,
        headers: { "Content-Type": "audio/wav" },
      });
    });
    const client = createFsrsCardsClient({
      baseUrl: "http://127.0.0.1:8000",
      fetch: fetchMock as unknown as typeof fetch,
    });

    const blob = await client.synthesizePronunciation({
      text: "hepatomegaly",
      voice_id: "en_US-test",
    });

    expect(blob.size).toBe(4);
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8000/v1/pronunciation",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          text: "hepatomegaly",
          voice_id: "en_US-test",
        }),
      }),
    );
  });

  it("lists pronunciation voices", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          available: true,
          engine: "piper",
          voices: [
            {
              id: "en_US-test",
              name: "English test",
              language: "en",
              sample_rate: 22050,
            },
          ],
          hint: null,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const client = createFsrsCardsClient({
      baseUrl: "http://127.0.0.1:8000",
      fetch: fetchMock as unknown as typeof fetch,
    });

    const status = await client.getPronunciationStatus();

    expect(status.available).toBe(true);
    expect(status.voices[0]?.id).toBe("en_US-test");
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8000/v1/pronunciation/status",
      expect.anything(),
    );
  });

  it("saves, lists, previews, and deletes custom pronunciation words", async () => {
    const entry = {
      word: "thiazide",
      ipa: "ˈθaɪə zˌaɪd",
      syllables: "ˈθaɪə zˌaɪd",
    };
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method === "DELETE") {
          return new Response(null, { status: 204 });
        }
        if (init?.method === undefined || init.method === "GET") {
          return new Response(JSON.stringify([entry]), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        const body = JSON.parse(String(init?.body)) as {
          ipa?: string;
        };
        if (body.ipa === "ˈθaɪəˌzaɪd") {
          return new Response(
            JSON.stringify({
              ipa: "ˈθaɪəˌzaɪd",
              syllables: "ˈθaɪə zˌaɪd",
            }),
            {
              status: 200,
              headers: { "Content-Type": "application/json" },
            },
          );
        }
        return new Response(JSON.stringify(entry), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      },
    );
    const client = createFsrsCardsClient({
      baseUrl: "http://127.0.0.1:8000",
      fetch: fetchMock as unknown as typeof fetch,
    });

    expect(
      await client.syllabifyPronunciation({ ipa: "ˈθaɪəˌzaɪd" }),
    ).toEqual({
      ipa: "ˈθaɪəˌzaɪd",
      syllables: "ˈθaɪə zˌaɪd",
    });
    expect(
      await client.savePronunciationCustomWord({
        word: "thiazide",
        ipa: "ˈθaɪə zˌaɪd",
      }),
    ).toEqual(entry);
    expect(await client.listPronunciationCustomWords()).toEqual([entry]);
    await client.deletePronunciationCustomWord("thiazide sux");

    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8000/v1/pronunciation/custom-words/thiazide%20sux",
      expect.objectContaining({ method: "DELETE" }),
    );
  });

  it("lists media with filters, sorting, and paging", async () => {
    const list = {
      items: [{ ...media, usage_count: 0 }],
      total: 1,
      offset: 25,
      limit: 25,
      total_bytes: 3,
      unused_count: 1,
      kind_counts: { all: 1, image: 1, audio: 0, video: 0 },
    };
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        expect(init?.signal).toBeInstanceOf(AbortSignal);
        return new Response(JSON.stringify(list), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      },
    );
    const client = createFsrsCardsClient({
      baseUrl: "http://127.0.0.1:8000",
      fetch: fetchMock as unknown as typeof fetch,
    });
    const controller = new AbortController();

    const result = await client.listMedia(
      {
        kind: "image",
        usage: "unused",
        q: "pix",
        sort: "name",
        direction: "asc",
        limit: 25,
        offset: 25,
      },
      { signal: controller.signal },
    );

    expect(result.total).toBe(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8000/v1/media?kind=image&usage=unused&q=pix&sort=name&direction=asc&limit=25&offset=25",
      expect.anything(),
    );
  });

  it("loads media detail with used-by notes", async () => {
    const detail = {
      ...media,
      usage_count: 1,
      used_by: [
        {
          note_id: "018f0000-0000-7000-8000-000000000002",
          title: "Spanish verbs",
          deck_id: "018f0000-0000-7000-8000-000000000003",
          deck_path: "Default",
          updated_at: "2026-11-09T10:00:00Z",
        },
      ],
      used_by_truncated: false,
    };
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify(detail), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const client = createFsrsCardsClient({
      baseUrl: "http://127.0.0.1:8000",
      fetch: fetchMock as unknown as typeof fetch,
    });

    const result = await client.getMedia(media.media_id);

    expect(result.used_by[0]?.title).toBe("Spanish verbs");
    expect(fetchMock).toHaveBeenCalledWith(
      `http://127.0.0.1:8000/v1/media/${media.media_id}`,
      expect.anything(),
    );
  });

  it("bulk deletes selected media and unused media", async () => {
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        expect(init?.method).toBe("POST");
        return new Response(
          JSON.stringify({ deleted: [media.media_id], in_use: [], missing: [] }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      },
    );
    const client = createFsrsCardsClient({
      baseUrl: "http://127.0.0.1:8000",
      fetch: fetchMock as unknown as typeof fetch,
    });

    await expect(
      client.bulkDeleteMedia([media.media_id]),
    ).resolves.toMatchObject({ deleted: [media.media_id] });
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8000/v1/media/bulk-delete",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ media_ids: [media.media_id] }),
      }),
    );

    await client.deleteUnusedMedia({ kind: "image", q: "drop" });
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8000/v1/media/delete-unused",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ kind: "image", q: "drop", tags: [] }),
      }),
    );
  });

  it("lists recycled media and runs recycle-bin actions", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith("/restore")) {
        return new Response(JSON.stringify({ restored: [media.media_id], missing: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (String(input).endsWith("/purge")) {
        return new Response(
          JSON.stringify({
            purged: [media.media_id],
            in_use: [],
            missing: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (String(input).endsWith("/recycle/empty")) {
        return new Response(JSON.stringify({ purged: [], in_use: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(
        JSON.stringify({
          items: [{ ...media, deleted_at: "2026-11-10T10:00:00Z" }],
          total: 1,
          offset: 0,
          limit: 50,
          total_bytes: 3,
          unused_count: 1,
          kind_counts: { all: 1, image: 1, audio: 0, video: 0 },
          tag_counts: [],
          recycled_count: 1,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });
    const client = createFsrsCardsClient({
      baseUrl: "http://127.0.0.1:8000",
      fetch: fetchMock as unknown as typeof fetch,
    });

    const result = await client.listMedia({
      deleted: true,
      sort: "deleted",
      direction: "desc",
    });
    expect(result.recycled_count).toBe(1);
    expect(result.items[0]?.deleted_at).toBe("2026-11-10T10:00:00Z");
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8000/v1/media?deleted=true&sort=deleted&direction=desc",
      expect.anything(),
    );

    await expect(client.restoreMedia([media.media_id])).resolves.toMatchObject({
      restored: [media.media_id],
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8000/v1/media/restore",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ media_ids: [media.media_id] }),
      }),
    );

    await expect(client.purgeMedia([media.media_id])).resolves.toMatchObject({
      purged: [media.media_id],
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8000/v1/media/purge",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ media_ids: [media.media_id] }),
      }),
    );

    await expect(client.emptyMediaRecycle()).resolves.toMatchObject({
      purged: [],
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8000/v1/media/recycle/empty",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("lists and acts on the content recycle bin", async () => {
    const noteId = "11111111-1111-4111-8111-111111111111";
    const definitionId = "22222222-2222-4222-8222-222222222222";
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/notes/restore") || url.endsWith("/cards/restore")) {
        return new Response(
          JSON.stringify({
            restored: [noteId],
            blocked: [],
            missing: [],
            restored_cards: 1,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.endsWith("/notes/purge") || url.endsWith("/cards/purge")) {
        return new Response(
          JSON.stringify({
            purged: [noteId],
            blocked: [],
            missing: [],
            purged_cards: 1,
            review_logs_deleted: 3,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.endsWith("/empty")) {
        return new Response(
          JSON.stringify({
            notes_purged: 1,
            cards_purged: 2,
            review_logs_deleted: 4,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({
          entries: [
            {
              kind: "note",
              id: noteId,
              note_id: noteId,
              card_id: null,
              card_definition_id: null,
              title: "Deleted note",
              deck_id: "33333333-3333-4333-8333-333333333333",
              deck_path: "Default",
              note_type_name: "Basic",
              template_name: null,
              card_count: 1,
              deleted_at: "2026-11-18T10:00:00Z",
              blocked_reason: null,
            },
          ],
          total: 1,
          counts: { notes: 1, cards: 0, total: 1 },
          limit: 50,
          offset: 0,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });
    const client = createFsrsCardsClient({
      baseUrl: "http://127.0.0.1:8000",
      fetch: fetchMock as unknown as typeof fetch,
    });

    const page = await client.listRecycleBin({ kind: "notes", q: "deleted" });
    expect(page.counts.total).toBe(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8000/v1/recycle-bin?kind=notes&q=deleted",
      expect.anything(),
    );

    await expect(client.restoreRecycleNotes([noteId])).resolves.toMatchObject({
      restored: [noteId],
      restored_cards: 1,
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8000/v1/recycle-bin/notes/restore",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ note_ids: [noteId] }),
      }),
    );

    await expect(
      client.purgeRecycleCards([definitionId]),
    ).resolves.toMatchObject({ purged_cards: 1, review_logs_deleted: 3 });
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8000/v1/recycle-bin/cards/purge",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ card_definition_ids: [definitionId] }),
      }),
    );

    await expect(client.emptyRecycleBin()).resolves.toMatchObject({
      notes_purged: 1,
      cards_purged: 2,
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8000/v1/recycle-bin/empty",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("requests recycled details explicitly", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          ...media,
          deleted_at: "2026-11-10T10:00:00Z",
          usage_count: 0,
          used_by: [],
          used_by_truncated: false,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const client = createFsrsCardsClient({
      baseUrl: "http://127.0.0.1:8000",
      fetch: fetchMock as unknown as typeof fetch,
    });

    await client.getMedia(media.media_id, { includeDeleted: true });
    expect(fetchMock).toHaveBeenCalledWith(
      `http://127.0.0.1:8000/v1/media/${media.media_id}?include_deleted=true`,
      expect.anything(),
    );
  });
});

describe("card action methods", () => {
  it("reads and writes a card flag", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ card_id: "card-1", flag: 2 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const client = createFsrsCardsClient({
      baseUrl: "http://127.0.0.1:8000",
      fetch: fetchMock as unknown as typeof fetch,
    });

    expect(await client.getCardFlag("card-1")).toEqual({ card_id: "card-1", flag: 2 });
    await client.setCardFlag("card-1", { flag: 2 });

    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "http://127.0.0.1:8000/v1/cards/card-1/flag",
      expect.objectContaining({ headers: { Accept: "application/json" } }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "http://127.0.0.1:8000/v1/cards/card-1/flag",
      expect.objectContaining({ method: "PUT" }),
    );
  });

  it("posts a reschedule and returns its per-card outcome", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          due: "2026-11-09T00:00:00Z",
          outcome: "postponed",
          postponed_count: 1,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const client = createFsrsCardsClient({
      baseUrl: "http://127.0.0.1:8000",
      fetch: fetchMock as unknown as typeof fetch,
    });

    const result = await client.rescheduleCard("card-1", { days: 3 });
    expect(result.outcome).toBe("postponed");
    expect(result.postponed_count).toBe(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8000/v1/cards/card-1/reschedule",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ days: 3 }),
      }),
    );
  });

  it("posts a full-history reschedule for selected cards", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          matched: 2,
          postponed: 1,
          advanced: 1,
          unchanged: 0,
          skipped: 0,
          failed: 0,
          items: [],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const client = createFsrsCardsClient({
      baseUrl: "http://127.0.0.1:8000",
      fetch: fetchMock as unknown as typeof fetch,
    });

    const result = await client.rescheduleCardsFromHistory(["card-1", "card-2"]);
    expect(result.postponed).toBe(1);
    expect(result.advanced).toBe(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8000/v1/cards/reschedule-history",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ card_ids: ["card-1", "card-2"] }),
      }),
    );
  });

  it("reads the reschedule context", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          today: "2026-11-06",
          due_day: "2026-11-01",
          days_until_due: -5,
          state: 2,
          priority: 3,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const client = createFsrsCardsClient({
      baseUrl: "http://127.0.0.1:8000",
      fetch: fetchMock as unknown as typeof fetch,
    });

    const context = await client.getCardRescheduleContext("card-1");
    expect(context.days_until_due).toBe(-5);
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8000/v1/cards/card-1/reschedule-context",
      expect.objectContaining({ headers: { Accept: "application/json" } }),
    );
  });
});

describe("preset reschedule methods", () => {
  const counts = {
    active_review: 4,
    new: 1,
    learning: 0,
    suspended: 1,
    buried: 0,
    inactive: 0,
    review_scope: 5,
    total: 6,
  };

  it("reads the preview", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          preset_id: "preset-1",
          preset_version: 3,
          reschedule_on_change: true,
          counts,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const client = createFsrsCardsClient({
      baseUrl: "http://127.0.0.1:8000",
      fetch: fetchMock as unknown as typeof fetch,
    });

    const preview = await client.getPresetReschedulePreview("preset-1");
    expect(preview.counts.review_scope).toBe(5);
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8000/v1/presets/preset-1/reschedule/preview",
      expect.objectContaining({ headers: { Accept: "application/json" } }),
    );
  });

  it("starts a run with the progress id and version", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          preset_id: "preset-1",
          preset_version: 3,
          status: "completed",
          reason: null,
          eligible: 5,
          processed: 5,
          postponed: 2,
          advanced: 2,
          unchanged: 1,
          skipped: 0,
          failed: 0,
          message: null,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const client = createFsrsCardsClient({
      baseUrl: "http://127.0.0.1:8000",
      fetch: fetchMock as unknown as typeof fetch,
    });

    const report = await client.presetReschedule("preset-1", {
      progress_id: "01234567-abcd-4abc-8abc-0123456789ab",
      expected_preset_version: 3,
    });
    expect(report.status).toBe("completed");
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8000/v1/presets/preset-1/reschedule",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          progress_id: "01234567-abcd-4abc-8abc-0123456789ab",
          expected_preset_version: 3,
        }),
      }),
    );
  });

  it("polls progress and cancels", async () => {
    const snapshot = {
      phase: "running",
      total: 5,
      processed: 2,
      postponed: 1,
      advanced: 1,
      unchanged: 0,
      skipped: 0,
      failed: 0,
      done: false,
      cancel_requested: false,
      message: null,
    };
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify(snapshot), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const client = createFsrsCardsClient({
      baseUrl: "http://127.0.0.1:8000",
      fetch: fetchMock as unknown as typeof fetch,
    });

    const progress = await client.getPresetRescheduleProgress(
      "preset-1",
      "run-1",
    );
    expect(progress.processed).toBe(2);
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8000/v1/presets/preset-1/reschedule/progress/run-1",
      expect.objectContaining({ headers: { Accept: "application/json" } }),
    );

    await client.cancelPresetReschedule("preset-1", "run-1");
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8000/v1/presets/preset-1/reschedule/progress/run-1/cancel",
      expect.objectContaining({ method: "POST" }),
    );
  });
});

describe("card retention method", () => {
  it("puts a retention override and returns the resolved value", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({ card_id: "card-1", retention: 0.85, source: "card" }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const client = createFsrsCardsClient({
      baseUrl: "http://127.0.0.1:8000",
      fetch: fetchMock as unknown as typeof fetch,
    });

    const updated = await client.setCardRetention("card-1", { retention: 0.85 });

    expect(updated).toEqual({ card_id: "card-1", retention: 0.85, source: "card" });
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8000/v1/cards/card-1/retention",
      expect.objectContaining({
        method: "PUT",
        body: JSON.stringify({ retention: 0.85 }),
      }),
    );
  });
});

describe("bulk card action methods", () => {
  it("posts flags, deck moves, and tag additions", async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ cards: 2, notes: 2 }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );
    const client = createFsrsCardsClient({
      baseUrl: "http://127.0.0.1:8000",
      fetch: fetchMock as unknown as typeof fetch,
    });

    await client.setCardFlags({ card_ids: ["card-1", "card-2"], flag: 4 });
    await client.moveNotesToDeck({ note_ids: ["note-1"], deck_id: "deck-1" });
    await client.addTagsToNotes({ note_ids: ["note-1"], tags: ["basic"] });
    await client.restoreCardFlags({
      items: [{ card_id: "card-1", flag: 0 }],
    });
    await client.restoreNotesDeck({
      items: [{ note_id: "note-1", deck_id: "deck-0" }],
    });
    await client.removeTagsFromNotes({
      items: [{ note_id: "note-1", tags: ["basic"] }],
    });

    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "http://127.0.0.1:8000/v1/cards/bulk/flag",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ card_ids: ["card-1", "card-2"], flag: 4 }),
      }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "http://127.0.0.1:8000/v1/notes/bulk/deck",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ note_ids: ["note-1"], deck_id: "deck-1" }),
      }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      3,
      "http://127.0.0.1:8000/v1/notes/bulk/tags",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ note_ids: ["note-1"], tags: ["basic"] }),
      }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      4,
      "http://127.0.0.1:8000/v1/cards/bulk/flag/restore",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ items: [{ card_id: "card-1", flag: 0 }] }),
      }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      5,
      "http://127.0.0.1:8000/v1/notes/bulk/deck/restore",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          items: [{ note_id: "note-1", deck_id: "deck-0" }],
        }),
      }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      6,
      "http://127.0.0.1:8000/v1/notes/bulk/tags/remove",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          items: [{ note_id: "note-1", tags: ["basic"] }],
        }),
      }),
    );
  });

  it("posts bulk note and card importance", async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ notes: 2, cards: 3 }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );
    const client = createFsrsCardsClient({
      baseUrl: "http://127.0.0.1:8000",
      fetch: fetchMock as unknown as typeof fetch,
    });

    await client.bulkSetNoteImportance({
      note_ids: ["note-1", "note-2"],
      tier: "a",
    });
    await client.bulkSetCardImportance({ card_ids: ["card-1"], tier: null });

    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "http://127.0.0.1:8000/v1/notes/bulk/importance",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          note_ids: ["note-1", "note-2"],
          tier: "a",
        }),
      }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "http://127.0.0.1:8000/v1/cards/bulk/importance",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ card_ids: ["card-1"], tier: null }),
      }),
    );
  });

  it("asks for tag and deck suggestions from a draft", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          tags: [{ name: "biology", score: 0.8, support: 2 }],
          decks: [
            {
              deck_id: "00000000-0000-4000-8000-000000000001",
              score: 0.7,
              support: 2,
            },
          ],
          indexed: 10,
          total: 12,
          coverage: 0.833,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const client = createFsrsCardsClient({ fetch: fetchMock as unknown as typeof fetch });

    const result = await client.suggestRetrieval({
      note_type: "basic",
      fields: { front: "Mitosis", back: "" },
      limit: 12,
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/retrieval/suggest",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          note_type: "basic",
          fields: { front: "Mitosis", back: "" },
          limit: 12,
        }),
      }),
    );
    expect(result.tags[0].name).toBe("biology");
  });

  it("indexes explicit notes for write-through", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          processed: 1,
          skipped: 1,
          model_id: "test-model",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const client = createFsrsCardsClient({
      fetch: fetchMock as unknown as typeof fetch,
    });

    const result = await client.indexRetrievalNotes(["note-1", "note-2"]);

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/retrieval/index-notes",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ note_ids: ["note-1", "note-2"] }),
      }),
    );
    expect(result).toEqual({
      processed: 1,
      skipped: 1,
      model_id: "test-model",
    });
  });

  it("surfaces a busy index as a 409 client error", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          error: {
            code: "retrieval_busy",
            message: "another indexing request is running",
            details: null,
          },
        }),
        { status: 409, headers: { "Content-Type": "application/json" } },
      ),
    );
    const client = createFsrsCardsClient({
      fetch: fetchMock as unknown as typeof fetch,
    });

    await expect(client.indexRetrievalNotes(["note-1"])).rejects.toMatchObject({
      status: 409,
      code: "retrieval_busy",
    });
  });

  it("shares one in-flight GET between concurrent callers", async () => {
    const okResponse = () =>
      new Response(
        JSON.stringify({
          status: "ok",
          database: "ok",
          fsrs_core_version: "0.2.0",
          library_file: "data/library.sqlite",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    let resolveFetch!: (response: Response) => void;
    let calls = 0;
    const fetchMock = vi.fn(() => {
      calls += 1;
      if (calls === 1) {
        return new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        });
      }
      return Promise.resolve(okResponse());
    });
    const client = createFsrsCardsClient({
      fetch: fetchMock as unknown as typeof fetch,
    });

    const first = client.getHealth();
    const second = client.getHealth();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    resolveFetch(okResponse());
    const [a, b] = await Promise.all([first, second]);
    expect(a.fsrs_core_version).toBe("0.2.0");
    expect(a).toBe(b);

    await client.getHealth();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("shares a rejection between concurrent GET callers", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          error: { code: "database_unavailable", message: "No database." },
        }),
        { status: 503, headers: { "Content-Type": "application/json" } },
      ),
    );
    const client = createFsrsCardsClient({
      fetch: fetchMock as unknown as typeof fetch,
    });

    const results = await Promise.allSettled([
      client.getHealth(),
      client.getHealth(),
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(results[0].status).toBe("rejected");
    expect(results[1].status).toBe("rejected");
  });
});

describe("profile methods", () => {
  it("reads status and posts unlock/password/rename requests", async () => {
    const status = {
      user_id: "user-1",
      display_name: "Default",
      locked: true,
      has_password: true,
      password_min_length: 8,
    };
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify(status), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const client = createFsrsCardsClient({
      fetch: fetchMock as unknown as typeof fetch,
    });

    await client.getProfileStatus();
    await client.unlockProfile({ password: "password-1" });
    await client.setProfilePassword({
      current_password: "password-1",
      new_password: "password-2",
    });
    await client.removeProfilePassword({ current_password: "password-1" });
    await client.renameProfile({ name: "Ana", current_password: "password-1" });

    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "/api/v1/profiles/status",
      expect.objectContaining({ headers: { Accept: "application/json" } }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/v1/profiles/unlock",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ password: "password-1" }),
      }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      3,
      "/api/v1/profiles/password",
      expect.objectContaining({
        method: "PUT",
        body: JSON.stringify({
          current_password: "password-1",
          new_password: "password-2",
        }),
      }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      4,
      "/api/v1/profiles/password/remove",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ current_password: "password-1" }),
      }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      5,
      "/api/v1/profiles/rename",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ name: "Ana", current_password: "password-1" }),
      }),
    );
  });
});

  it("passes repeated media tag filters", async () => {
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        new Response("{}", { status: 200 }),
    );
    const client = createFsrsCardsClient({
      fetch: fetchMock as unknown as typeof fetch,
    });

    await client.listMedia({ tags: ["anatomy", "heart"] });

    expect(fetchMock.mock.calls[0]?.[0]).toContain(
      "tags=anatomy&tags=heart",
    );
  });

  it("sends media metadata updates and tag operations", async () => {
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        new Response("{}", { status: 200 }),
    );
    const client = createFsrsCardsClient({
      fetch: fetchMock as unknown as typeof fetch,
    });

    await client.updateMedia("media-1", { original_name: "new.png" });
    await client.bulkTagMedia({
      media_ids: ["media-1"],
      add: ["anatomy"],
      remove: [],
    });
    await client.renameMediaTag({ from: "anatomy", to: "body" });
    await client.deleteMediaTag({ tag: "body" });

    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({
      method: "PATCH",
      body: JSON.stringify({ original_name: "new.png" }),
    });
    expect(fetchMock.mock.calls[1]?.[0]).toContain("/v1/media/bulk-tags");
    expect(fetchMock.mock.calls[2]?.[0]).toContain("/v1/media/tags/rename");
    expect(fetchMock.mock.calls[3]?.[0]).toContain("/v1/media/tags/delete");
  });

  it("requests media tag suggestions with a status signal", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          items: [
            {
              tag: "anatomy",
              score: 1,
              support: 1,
              tier: "named",
              reason: "title",
            },
          ],
          mode: "lexical",
          indexed: 0,
          total: 0,
          coverage: 0,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const client = createFsrsCardsClient({
      baseUrl: "http://127.0.0.1:8000",
      fetch: fetchMock as unknown as typeof fetch,
    });
    const controller = new AbortController();

    const result = await client.suggestMediaTags("media-1", {
      limit: 6,
      semantic: false,
      semanticMinScore: 0.45,
      semanticLimit: 0,
      noteLimit: 3,
      signal: controller.signal,
    });

    expect(result.items[0]?.tag).toBe("anatomy");
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8000/v1/media/media-1/tag-suggestions?limit=6&semantic=false&semantic_min_score=0.45&semantic_limit=0&note_limit=3",
      expect.objectContaining({ signal: controller.signal }),
    );
  });

  it("exports, inspects, and imports a note type file", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/v1/export/note-type")) {
        return new Response(
          JSON.stringify({
            format: "fsrs-cards-note-type",
            format_version: 1,
            exported_at: "2026-11-12T10:00:00+00:00",
            source: {
              app: "fsrs-cards",
              library_schema_version: 41,
              kind: "custom",
              key: "custom",
            },
            note_type: {
              name: "Custom",
              schema_version: 1,
              fields: [],
              templates: [],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.endsWith("/v1/import/note-type/inspect")) {
        return new Response(
          JSON.stringify({
            format: "note-type",
            format_version: 1,
            name: "Custom",
            proposed_name: "Custom (imported)",
            kind: "basic",
            field_count: 1,
            template_count: 1,
            can_import: true,
            options: {
              latex_svg: false,
              allows_multiple_correct: false,
              quick_add: false,
              has_latex_header: false,
              has_latex_footer: false,
              sort_field_name: null,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({
          note_type_id: "nt-1",
          key: "custom_import",
          name: "Custom (imported)",
          kind: "basic",
          is_builtin: false,
          note_count: 0,
          latex_header: null,
          latex_footer: null,
          latex_svg: false,
          allows_multiple_correct: false,
          quick_add: false,
          fields: [],
          templates: [],
        }),
        { status: 201, headers: { "Content-Type": "application/json" } },
      );
    });
    const client = createFsrsCardsClient({
      baseUrl: "http://127.0.0.1:8000",
      fetch: fetchMock as unknown as typeof fetch,
    });

    const document = await client.exportNoteType("nt-1");
    const preview = await client.inspectNoteTypeImport({ content: "{}" });
    const imported = await client.importNoteType({ content: "{}" });

    expect(document.note_type.name).toBe("Custom");
    expect(preview.proposed_name).toBe("Custom (imported)");
    expect(imported.note_type_id).toBe("nt-1");
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "http://127.0.0.1:8000/v1/export/note-type?note_type_id=nt-1",
      expect.objectContaining({
        headers: { Accept: "application/json" },
      }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "http://127.0.0.1:8000/v1/import/note-type/inspect",
      expect.objectContaining({ method: "POST" }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      3,
      "http://127.0.0.1:8000/v1/import/note-type",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("posts the .fsz export options and returns the response stream", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
      new Response(new Uint8Array([80, 75]), {
        status: 200,
        headers: {
          "Content-Type": "application/zip",
          "Content-Disposition": 'attachment; filename="collection.fsz"',
        },
      }),
    );
    const client = createFsrsCardsClient({
      baseUrl: "http://127.0.0.1:8000",
      fetch: fetchMock as unknown as typeof fetch,
    });

    const response = await client.exportFsz({
      mode: "fresh",
      includeMedia: false,
      progressId: "progress-1",
    });

    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({ Accept: "application/zip" });
    expect(JSON.parse(String(init.body))).toEqual({
      mode: "fresh",
      include_media: false,
      include_presets: true,
      progress_id: "progress-1",
    });
    expect(response.headers.get("content-disposition")).toContain("collection.fsz");
  });

  it("posts the .fszd export scope and uses deck archive routes", async () => {
    const fetchMock = vi.fn(async (url: string, _init?: RequestInit) =>
      url.endsWith("/v1/export/fszd")
        ? new Response(new Uint8Array([80, 75]), {
            status: 200,
            headers: {
              "Content-Type": "application/zip",
              "Content-Disposition": 'attachment; filename="deck.fszd"',
            },
          })
        : new Response("{}", {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
    );
    const client = createFsrsCardsClient({
      baseUrl: "http://127.0.0.1:8000",
      fetch: fetchMock as unknown as typeof fetch,
    });
    const file = new File([new Uint8Array([80, 75])], "deck.fszd");

    await client.exportFszd({
      scope: {
        kind: "deck",
        deck_id: "deck-1",
        include_subdecks: true,
      },
      mode: "full",
      includeMedia: true,
      progressId: "progress-3",
    });
    const exportInit = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(fetchMock.mock.calls[0]?.[0]).toContain("/v1/export/fszd");
    expect(JSON.parse(String(exportInit.body))).toEqual({
      scope: {
        kind: "deck",
        deck_id: "deck-1",
        include_subdecks: true,
      },
      mode: "full",
      include_media: true,
      include_presets: true,
      progress_id: "progress-3",
    });

    await client.inspectFszd(file);
    await client.importFszd(
      file,
      { mode: "auto", existing_notes: "update" },
      "progress-4",
    );
    expect(fetchMock.mock.calls[1]?.[0]).toContain(
      "/v1/import/fszd/inspect",
    );
    expect(fetchMock.mock.calls[2]?.[0]).toContain("/v1/import/fszd");
    const form = fetchMock.mock.calls[2]?.[1]?.body as FormData;
    expect(form.get("progress_id")).toBe("progress-4");
    expect(JSON.parse(String(form.get("options")))).toMatchObject({
      mode: "auto",
      existing_notes: "update",
    });
  });

  it("inspects and imports a .fsz with multipart options", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
      new Response(
        JSON.stringify({
          format: "fsz",
          format_version: 1,
          schema_version: 44,
          exported_at: "2026-11-17T10:00:00+00:00",
          mode: "full",
          counts: { notes: 1 },
          media_included: false,
          media_count: 0,
          media_bytes: 0,
          container_size: 100,
          can_restore: true,
          sections: [],
          notes_preview: [],
          warnings: [],
          mode_label: undefined,
          added: 1,
          updated: 0,
          unchanged: 0,
          ignored: 0,
          skipped: 0,
          total_rows: 1,
          cancelled: false,
          errors: [],
          errors_total: 0,
          errors_truncated: false,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const client = createFsrsCardsClient({
      baseUrl: "http://127.0.0.1:8000",
      fetch: fetchMock as unknown as typeof fetch,
    });
    const file = new File([new Uint8Array([80, 75])], "collection.fsz");

    await client.inspectFsz(file);
    await client.importFsz(
      file,
      { mode: "auto", existing_notes: "update" },
      "progress-2",
    );

    const inspectInit = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(inspectInit.body).toBeInstanceOf(FormData);
    const importInit = fetchMock.mock.calls[1]?.[1] as RequestInit;
    const form = importInit.body as FormData;
    expect(form.get("progress_id")).toBe("progress-2");
    expect(JSON.parse(String(form.get("options")))).toMatchObject({
      mode: "auto",
      existing_notes: "update",
    });
  });

it("requests a bounded overview unless all time is selected", async () => {
  const fetchMock = vi.fn(async () =>
    new Response(JSON.stringify({ today: "2026-11-26" }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }),
  );
  const client = createFsrsCardsClient({
    fetch: fetchMock as unknown as typeof fetch,
  });

  await client.getOverviewStats("deck-1", "tag:geo");
  expect(fetchMock).toHaveBeenLastCalledWith(
    "/api/v1/stats/overview?deck_id=deck-1&query=tag%3Ageo",
    expect.anything(),
  );

  await client.getOverviewStats("deck-1", "tag:geo", true);
  expect(fetchMock).toHaveBeenLastCalledWith(
    "/api/v1/stats/overview?deck_id=deck-1&query=tag%3Ageo&all_time=true",
    expect.anything(),
  );
});

describe("progress and cancellation calls", () => {
  it("posts a simulator cancellation", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          job_id: "job-1",
          status: "cancelled",
          phase: "Cancelled",
          completed: 0,
          total: 0,
          progress: null,
          message: "Simulation cancelled",
          workers: 1,
          source: "synthetic",
          created_at: "2026-12-05T12:00:00Z",
          updated_at: "2026-12-05T12:00:01Z",
          stages: [],
          stage: null,
          overall: null,
          cancel_requested: true,
          result: null,
          error: null,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const client = createFsrsCardsClient({
      fetch: fetchMock as unknown as typeof fetch,
    });

    const job = await client.cancelRevisionSimulation("job-1");

    expect(job.status).toBe("cancelled");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/revision-simulations/job-1/cancel",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("forwards the progress id on split-set commit", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          format: "fszd",
          added: 1,
          updated: 0,
          unchanged: 0,
          ignored: 0,
          skipped: 0,
          total_rows: 1,
          cancelled: false,
          rolled_back: false,
          counts: {},
          errors: [],
          errors_total: 0,
          duration_ms: 1,
          undo_token: null,
          report_id: "report-1",
          dry_run: false,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const client = createFsrsCardsClient({
      fetch: fetchMock as unknown as typeof fetch,
    });
    const controller = new AbortController();

    await client.commitImportSet(
      "set-1",
      '{"mode":"merge"}',
      "progress-1",
      controller.signal,
    );

    const init = (
      fetchMock.mock.calls[0] as unknown as [
        RequestInfo | URL,
        RequestInit | undefined,
      ]
    )[1];
    const body = init?.body as FormData;
    expect(body.get("progress_id")).toBe("progress-1");
    expect(init?.signal).toBe(controller.signal);
  });

  it("sends a progress id when exporting fszc and polls it", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/v1/export/fszc/progress/progress-1")) {
        return new Response(
          JSON.stringify({
            phase: "writing",
            processed: 1,
            total: 2,
            current: "records/0001.json",
            done: false,
            cancelled: false,
            message: null,
            stage: "writing",
            stage_index: 3,
            stage_count: 3,
            unit: "records",
            overall_processed: 1,
            overall_unit: "records",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: { "Content-Type": "application/zip" },
      });
    });
    const client = createFsrsCardsClient({
      fetch: fetchMock as unknown as typeof fetch,
    });

    await client.exportFszc(
      {
        scope: { kind: "collection" },
        qbankId: "uworld_step1",
        year: "2026",
        progressId: "progress-1",
      },
    );
    const init = (
      fetchMock.mock.calls[0] as unknown as [
        RequestInfo | URL,
        RequestInit | undefined,
      ]
    )[1];
    expect(JSON.parse(String(init?.body)).progress_id).toBe("progress-1");

    const snapshot = await client.getFszcExportProgress("progress-1");
    expect(snapshot.overall_processed).toBe(1);
    expect(snapshot.stage).toBe("writing");
  });

  it("calls document and recycle-bin document endpoints", async () => {
    const documentId = "44444444-4444-4444-8444-444444444444";
    const document = {
      document_id: documentId,
      title: "Reading notes",
      body: "# Body",
      context: "Why it was saved",
      summary: "- Point one",
      source: "https://example.test/article",
      tags: ["reading"],
      created_at: "2026-12-14T10:00:00Z",
      updated_at: "2026-12-14T10:00:00Z",
    };
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (init?.method === "DELETE") {
        return new Response(null, { status: 204 });
      }
      if (url.endsWith("/v1/documents")) {
        return init?.method === "POST"
          ? new Response(JSON.stringify(document), {
              status: 201,
              headers: { "Content-Type": "application/json" },
            })
          : new Response(
              JSON.stringify([
                {
                  document_id: documentId,
                  title: "Reading notes",
                  context: document.context,
                  tags: document.tags,
                  created_at: document.created_at,
                  updated_at: document.updated_at,
                },
              ]),
              { status: 200, headers: { "Content-Type": "application/json" } },
            );
      }
      if (url.endsWith("/v1/recycle-bin/documents/restore")) {
        return new Response(
          JSON.stringify({
            restored: [documentId],
            blocked: [],
            missing: [],
            restored_cards: 0,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.endsWith("/v1/recycle-bin/documents/purge")) {
        return new Response(
          JSON.stringify({
            purged: [documentId],
            blocked: [],
            missing: [],
            purged_cards: 0,
            review_logs_deleted: 0,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify(document), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    const client = createFsrsCardsClient({
      baseUrl: "http://127.0.0.1:8000",
      fetch: fetchMock as unknown as typeof fetch,
    });

    await expect(client.listDocuments()).resolves.toMatchObject([
      {
        document_id: documentId,
        title: "Reading notes",
        context: "Why it was saved",
        tags: ["reading"],
      },
    ]);
    await expect(
      client.createDocument({
        title: "Reading notes",
        body: "# Body",
        context: "Why it was saved",
        summary: "- Point one",
        comments: "Keep reading",
        source: "https://example.test/article",
        tags: ["reading"],
      }),
    ).resolves.toMatchObject({ document_id: documentId, tags: ["reading"] });
    await expect(client.getDocument(documentId)).resolves.toMatchObject({
      body: "# Body",
      context: "Why it was saved",
      summary: "- Point one",
      source: "https://example.test/article",
      tags: ["reading"],
    });
    await expect(
      client.updateDocument(documentId, { title: "Renamed", tags: ["reading"] }),
    ).resolves.toMatchObject({ document_id: documentId });
    await expect(client.deleteDocument(documentId)).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledWith(
      `http://127.0.0.1:8000/v1/documents/${documentId}`,
      expect.objectContaining({ method: "DELETE" }),
    );

    await expect(
      client.restoreRecycleDocuments([documentId]),
    ).resolves.toMatchObject({ restored: [documentId] });
    await expect(
      client.purgeRecycleDocuments([documentId]),
    ).resolves.toMatchObject({ purged: [documentId] });
  });
});
