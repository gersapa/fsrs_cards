import { ProfileDialog, useProfileDialogAction } from "./ProfileDialog";
import { profileRemoveWarning } from "./profileModel";

export interface ProfileRemoveDialogProps {
  profileName: string;
  container?: HTMLElement | null;
  testId: string;
  onCancel(): void;
  onConfirm(): Promise<void>;
}

export function ProfileRemoveDialog({
  profileName,
  container,
  testId,
  onCancel,
  onConfirm,
}: ProfileRemoveDialogProps) {
  const action = useProfileDialogAction(onConfirm);
  return (
    <ProfileDialog
      title="Remove profile from list"
      testId={testId}
      confirmLabel="Remove"
      confirmBusyLabel="Removing…"
      busy={action.busy}
      danger
      error={action.error}
      description={profileRemoveWarning(profileName)}
      container={container}
      onCancel={onCancel}
      onConfirm={() => void action.run()}
    />
  );
}
