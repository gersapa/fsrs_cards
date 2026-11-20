import type { ProfileSummary } from "../../platform";
import { ProfileDialog, useProfileDialogAction } from "./ProfileDialog";
import { profileSwitchWarning } from "./profileModel";

export interface ProfileSwitchDialogProps {
  profile: ProfileSummary;
  hasDirtyEditors: boolean;
  container?: HTMLElement | null;
  testId: string;
  onCancel(): void;
  onConfirm(): Promise<void>;
}

export function ProfileSwitchDialog({
  profile,
  hasDirtyEditors,
  container,
  testId,
  onCancel,
  onConfirm,
}: ProfileSwitchDialogProps) {
  const action = useProfileDialogAction(onConfirm);
  return (
    <ProfileDialog
      title="Switch profile"
      testId={testId}
      confirmLabel="Restart and switch"
      confirmBusyLabel="Switching…"
      busy={action.busy}
      error={action.error}
      description={profileSwitchWarning(profile, hasDirtyEditors)}
      container={container}
      onCancel={onCancel}
      onConfirm={() => void action.run()}
    />
  );
}
