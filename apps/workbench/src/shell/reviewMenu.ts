import type { ContextMenuItem } from "./ContextMenu";
import {
  AD_HOC_REVIEW_MODE_INFOS,
  type AdHocReviewMode,
} from "./adHocReview";

/**
 * One Review item with Standard, Forced, and Cram in its submenu. Shared by
 * Quick Search and the Browser filter tree so the labels and disabled rules
 * stay identical.
 */
export function reviewContextMenuItem(input: {
  onSelect: (mode: AdHocReviewMode) => void;
  disabled?: boolean;
  title?: string;
  testId?: string;
}): ContextMenuItem {
  return {
    label: "Review",
    disabled: input.disabled,
    title:
      input.title ?? "Standard, Forced, or Cram review of this set.",
    testId: input.testId,
    submenu: AD_HOC_REVIEW_MODE_INFOS.map((info) => ({
      label: info.label,
      title: info.description,
      disabled: input.disabled,
      testId:
        input.testId === undefined
          ? undefined
          : `${input.testId}-${info.mode}`,
      onSelect: () => input.onSelect(info.mode),
    })),
  };
}
