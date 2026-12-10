export interface FlagGlyphProps {
  /** Fill the flag body; the outline alone marks an unflagged card. */
  filled?: boolean;
  /** Rendered width and height in pixels. */
  size?: number;
}

/** The shared flag mark for the flag button and the Review kicker. */
export function FlagGlyph({ filled = false, size = 16 }: FlagGlyphProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M4 14.25V2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <path
        d="M4.9 2.6h6.6L10 5l1.5 2.4H4.9z"
        fill={filled ? "currentColor" : "none"}
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
    </svg>
  );
}
