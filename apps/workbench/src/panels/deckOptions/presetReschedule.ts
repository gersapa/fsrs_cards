import type {
  PresetReschedulePreviewOut,
  PresetRescheduleProgressOut,
  PresetRescheduleReportOut,
} from "@fsrs-cards/api-client";

import { formatCount } from "../../shell/progress/stageProgress";

export function rescheduleProgressId(): string {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi?.randomUUID) {
    return cryptoApi.randomUUID();
  }
  const bytes = new Uint8Array(16);
  cryptoApi?.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

export function initialSnapshot(
  preview: PresetReschedulePreviewOut,
): PresetRescheduleProgressOut {
  return {
    phase: "running",
    total: preview.counts.review_scope,
    processed: 0,
    postponed: 0,
    advanced: 0,
    unchanged: 0,
    skipped: 0,
    failed: 0,
    done: false,
    cancel_requested: false,
    message: null,
  };
}

export function reportStatusLabel(report: PresetRescheduleReportOut): string {
  switch (report.status) {
    case "completed":
      return "completed";
    case "cancelled":
      return "cancelled";
    case "stopped":
      return report.reason === "disabled"
        ? "stopped — reschedule was turned off"
        : "stopped — the preset changed";
    default:
      return "failed";
  }
}

export function reportDetail(report: PresetRescheduleReportOut): string {
  const parts = [
    `${formatCount(report.processed)} of ${formatCount(report.eligible)} cards`,
    `${formatCount(report.postponed)} postponed`,
    `${formatCount(report.advanced)} advanced`,
    `${formatCount(report.unchanged)} unchanged`,
  ];
  if (report.skipped > 0) {
    parts.push(`${formatCount(report.skipped)} skipped`);
  }
  if (report.failed > 0) {
    parts.push(`${formatCount(report.failed)} failed`);
  }
  return parts.join(" · ");
}

export function skipBreakdown(preview: PresetReschedulePreviewOut): string {
  const counts = preview.counts;
  const skipped =
    counts.suspended + counts.buried + counts.new + counts.learning;
  if (skipped === 0) {
    return "";
  }
  return ` (${formatCount(skipped)} not replayed: ${formatCount(counts.new)} new, ${formatCount(counts.learning)} learning, ${formatCount(counts.suspended)} suspended, ${formatCount(counts.buried)} buried)`;
}
