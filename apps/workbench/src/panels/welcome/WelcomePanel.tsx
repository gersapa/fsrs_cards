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
        <h2>Quick start</h2>
        <ol className={styles.steps}>
          <li>
            Open <strong>Import / export</strong> and load the sample CSV (or paste your
            questions). Imported cards are NEW and due immediately.
          </li>
          <li>
            Open <strong>Review</strong> and rate the cards that are due with FSRS. The
            stream recalculates whenever you open it.
          </li>
          <li>
            Use <strong>Settings → Data &amp; backups</strong> to snapshot or restore the
            desktop library.
          </li>
        </ol>
        <p>
          New cards are introduced under your preset&apos;s daily new-card limit; raise the
          limit in Settings or the session allowance if you want more today.
        </p>
      </div>
      <footer className={styles.slice}>
        <h2>Current slice</h2>
        <p>
          v1 is complete: sessions in every mode, exam plans with staleness decisions,
          statistics by kind, settings, import/export, and a hosted bearer-auth API over
          PostgreSQL. Plans never change scheduling state.
        </p>
      </footer>
    </section>
  );
}
