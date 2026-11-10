import type { MediaKind } from "@fsrs-cards/api-client";

import styles from "./MediaKindIcon.module.css";

export function MediaKindIcon({
  kind,
  size = 18,
}: {
  kind: MediaKind;
  size?: number;
}) {
  const common = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.7,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
  if (kind === "audio") {
    return (
      <svg {...common} className={styles.icon}>
        <path d="M9 18V6l10-2v12" />
        <circle cx="6" cy="18" r="3" />
        <circle cx="19" cy="16" r="3" />
      </svg>
    );
  }
  if (kind === "video") {
    return (
      <svg {...common} className={styles.icon}>
        <rect x="3" y="6" width="13" height="12" rx="2" />
        <path d="m16 10 5-3v10l-5-3" />
      </svg>
    );
  }
  if (kind === "other") {
    return (
      <svg {...common} className={styles.icon}>
        <path d="M6 3h8l4 4v14H6z" />
        <path d="M14 3v5h5" />
      </svg>
    );
  }
  return (
    <svg {...common} className={styles.icon}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <circle cx="9" cy="10" r="1.5" />
      <path d="m4 18 5-5 4 4 3-3 4 4" />
    </svg>
  );
}
