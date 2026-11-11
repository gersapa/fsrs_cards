import type { BackendInfo } from "../platform";

import styles from "./BootScreen.module.css";

export interface BootScreenProps {
  status: "starting" | "error";
  info?: BackendInfo;
  onRetry?: () => void;
  onReveal?: () => void;
  onChooseProfile?: () => void;
}

export function BootScreen({
  status,
  info,
  onRetry,
  onReveal,
  onChooseProfile,
}: BootScreenProps) {
  return (
    <div className={styles.screen} role="status" aria-live="polite">
      <div className={styles.card}>
        <h1 className={styles.title}>FSRS Cards</h1>
        {status === "starting" ? (
          <p className={styles.message}>Starting your library…</p>
        ) : (
          <>
            <p className={styles.message}>The local backend could not start.</p>
            {info?.error ? <p className={styles.error}>{info.error}</p> : null}
            {info?.libraryPath ? (
              <p className={styles.path}>Library: {info.libraryPath}</p>
            ) : null}
            {info?.logPath ? <p className={styles.path}>Log: {info.logPath}</p> : null}
            <div className={styles.actions}>
              {onChooseProfile ? (
                <button className={styles.button} onClick={onChooseProfile}>
                  Choose profile
                </button>
              ) : null}
              {onRetry ? (
                <button className={styles.button} onClick={onRetry}>
                  Retry
                </button>
              ) : null}
              {onReveal && info?.logPath ? (
                <button className={styles.button} onClick={onReveal}>
                  Reveal logs
                </button>
              ) : null}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
