import type { HealthResponse } from "@fsrs-cards/api-client";
import { useEffect, useState } from "react";

import { useServices } from "../../shell/PanelServicesContext";
import type { PanelProps } from "../../shell/types";
import styles from "./WelcomePanel.module.css";

export function WelcomePanel({ instance }: PanelProps) {
  const { client } = useServices();
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    client
      .getHealth()
      .then((response) => {
        if (active) {
          setHealth(response);
          setError(null);
        }
      })
      .catch((caught: unknown) => {
        if (active) {
          setHealth(null);
          setError(caught instanceof Error ? caught.message : "The API is unreachable.");
        }
      });
    return () => {
      active = false;
    };
  }, [client]);

  return (
    <section className={styles.panel} data-testid="welcome-panel">
      <p className={styles.eyebrow}>{instance.title}</p>
      <h1 className={styles.title}>FSRS Cards</h1>
      <p className={styles.lead}>
        A card-only spaced-repetition app with Anki-style notes and cards, exam-date planning,
        and multiple-choice reviews whose option positions change every repetition.
      </p>
      <div className={styles.status} role="status">
        <span className={health ? styles.ok : error ? styles.error : styles.pending}>
          {health ? "API connected" : error ? "API unavailable" : "Checking API…"}
        </span>
        {health ? (
          <span>
            fsrs-core {health.fsrs_core_version} · exam_revision{" "}
            {health.exam_revision_version}
          </span>
        ) : null}
        {error ? <span>{error}</span> : null}
      </div>
      <div className={styles.next}>
        <h2>v1 complete</h2>
        <p>
          The full local-first workflow is in place — authoring, every review mode, exam
          planning, statistics, settings, import/export — and the same API runs hosted on
          PostgreSQL with bearer authentication. Multiple-choice cards reshuffle on every
          serving; plans never change scheduling state.
        </p>
      </div>
    </section>
  );
}
