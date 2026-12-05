import { StageProgress } from "../../shell/progress/StagedProgress";
import type { FszcProgressState } from "./fszcProgress";
import { buildTransferProgressView } from "./transferProgress";

export interface ArchiveProgressBarProps {
  state: FszcProgressState;
  kind: "import" | "export";
  onCancel(): void;
}

export function ArchiveProgressBar({
  state,
  kind,
  onCancel,
}: ArchiveProgressBarProps) {
  const view = buildTransferProgressView(state, kind, Date.now());
  const canCancel =
    view.completion === null &&
    view.stage !== null &&
    !state.cancelling &&
    (view.overall?.tone ?? view.stage.tone) === "active";

  return (
    <StageProgress
      view={view}
      cancel={
        canCancel
          ? {
              label: "Cancel",
              pendingLabel: "Cancelling…",
              pending: state.cancelling,
              onCancel,
              testId: "fsz-cancel",
            }
          : null
      }
      testId="fsz-progress"
      overallTestId="fsz-progress-overall"
      stageTestId="fsz-progress-bar"
    />
  );
}
