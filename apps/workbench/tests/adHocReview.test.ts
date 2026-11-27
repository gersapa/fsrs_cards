import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import type { ReviewStreamOut } from "@fsrs-cards/api-client";
import { describe, expect, it } from "vitest";

import {
  AD_HOC_REVIEW_MODE_INFOS,
  adHocCardScope,
  adHocQueryScope,
  adHocReviewRequest,
  reviewLoadSource,
  reviewQueueBody,
  shouldReturnToSession,
  startAdHocReview,
  streamWithoutCard,
  streamWithoutCards,
  takePendingAdHocReview,
  type AdHocReviewRequest,
  type AdHocReviewScope,
} from "../src/shell/adHocReview";

const SOURCE_ROOT = resolve(fileURLToPath(new URL("../src", import.meta.url)));

function request(
  mode: AdHocReviewRequest["mode"],
  scope: Partial<AdHocReviewScope> = {},
): AdHocReviewRequest {
  return {
    mode,
    label: "Selection",
    scope: { include_new: true, include_subdecks: false, ...scope },
  };
}

function queue(): ReviewStreamOut {
  return {
    as_of: "2026-11-26T12:00:00Z",
    study_day: "2026-11-26",
    counts: { learning: 1, review: 1, new: 1, total: 3 },
    items: [
      { card_id: "learning", category: "learning" },
      { card_id: "review", category: "review" },
      { card_id: "new", category: "new" },
    ],
  } as unknown as ReviewStreamOut;
}

describe("ad-hoc review helpers", () => {
  it("maps a request to the POST queue body", () => {
    expect(reviewQueueBody(request("forced", { card_ids: ["a"] }))).toEqual({
      mode: "forced",
      scope: {
        include_new: true,
        include_subdecks: false,
        card_ids: ["a"],
      },
    });
  });

  it("prefers an ad-hoc queue over a session and the stream", () => {
    expect(reviewLoadSource(request("standard"), true)).toBe("adHoc");
    expect(reviewLoadSource(null, true)).toBe("session");
    expect(reviewLoadSource(null, false)).toBe("stream");
  });

  it("returns to a running session only for Standard/Forced completion", () => {
    expect(shouldReturnToSession(request("standard"), 0, true, true)).toBe(true);
    expect(shouldReturnToSession(request("forced"), 0, true, true)).toBe(true);
    expect(shouldReturnToSession(request("cram"), 0, true, true)).toBe(false);
    expect(shouldReturnToSession(request("standard"), 1, true, true)).toBe(false);
    expect(shouldReturnToSession(request("standard"), 0, false, true)).toBe(false);
    expect(shouldReturnToSession(request("standard"), 0, true, false)).toBe(false);
  });

  it("defines the three modes in display order", () => {
    expect(AD_HOC_REVIEW_MODE_INFOS.map((info) => info.mode)).toEqual([
      "standard",
      "forced",
      "cram",
    ]);
    expect(AD_HOC_REVIEW_MODE_INFOS.map((info) => info.label)).toEqual([
      "Standard",
      "Forced",
      "Cram (practice)",
    ]);
    for (const info of AD_HOC_REVIEW_MODE_INFOS) {
      expect(info.hint).not.toBe("");
      expect(info.description).not.toBe("");
    }
  });

  it("builds node-only query and card scopes", () => {
    expect(adHocQueryScope("tag:geo")).toEqual({
      deck_ids: [],
      include_subdecks: false,
      tag: null,
      group_id: null,
      card_ids: [],
      include_new: true,
      query: "tag:geo",
      rsd: null,
    });
    expect(adHocCardScope(["a", "b"])).toMatchObject({
      card_ids: ["a", "b"],
      query: null,
      include_new: true,
    });
  });

  it("stores the pending request before emitting it", () => {
    const order: string[] = [];
    const built = adHocReviewRequest(
      "forced",
      "Deck: Anatomy",
      adHocQueryScope("deck:Anatomy"),
    );
    startAdHocReview(built, (payload) => {
      order.push(takePendingAdHocReview() === payload ? "pending" : "missing");
      order.push("emit");
    });
    expect(order).toEqual(["pending", "emit"]);
  });

  it("removes graded cards and recomputes the counts", () => {
    const afterOne = streamWithoutCard(queue(), "review");
    expect(afterOne.items.map((item) => item.card_id)).toEqual([
      "learning",
      "new",
    ]);
    expect(afterOne.counts).toEqual({
      learning: 1,
      review: 0,
      new: 1,
      total: 2,
    });

    const afterAll = streamWithoutCards(
      queue(),
      new Set(["learning", "new"]),
    );
    expect(afterAll.items.map((item) => item.card_id)).toEqual(["review"]);
    expect(afterAll.counts).toEqual({
      learning: 0,
      review: 1,
      new: 0,
      total: 1,
    });
  });
});

describe("ad-hoc review call sites", () => {
  for (const path of [
    "panels/browse/BrowsePanel.tsx",
    "panels/quickSearch/QuickSearchPanel.tsx",
    "panels/overview/OverviewPanel.tsx",
  ]) {
    it(`${path} does not create sessions`, () => {
      const text = readFileSync(join(SOURCE_ROOT, path), "utf8");
      expect(text).not.toContain("startSession");
      expect(text).toContain("review.adHocRequested");
    });
  }
});
