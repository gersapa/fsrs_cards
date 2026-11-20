import { useState } from "react";

import {
  ProfileDialog,
  ProfileDialogField,
  useProfileDialogAction,
} from "./ProfileDialog";
import {
  profileConfirmNameProblem,
  profileCurrentPasswordProblem,
  profileDeleteWarning,
  profileEraseWarning,
} from "./profileModel";

export interface ProfileDeleteDialogProps {
  mode: "delete" | "erase";
  profileName: string;
  isLastProfile?: boolean;
  requiresCurrentPassword?: boolean;
  requireTypedName?: boolean;
  container?: HTMLElement | null;
  testId: string;
  onCancel(): void;
  onConfirm(input: {
    confirmName: string;
    currentPassword: string | null;
  }): Promise<void>;
}

export function ProfileDeleteDialog({
  mode,
  profileName,
  isLastProfile = false,
  requiresCurrentPassword = false,
  requireTypedName = true,
  container,
  testId,
  onCancel,
  onConfirm,
}: ProfileDeleteDialogProps) {
  const [confirmName, setConfirmName] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const erasing = mode === "erase";
  const action = useProfileDialogAction(() =>
    onConfirm({
      confirmName: requireTypedName ? confirmName.trim() : profileName,
      currentPassword: requiresCurrentPassword ? currentPassword : null,
    }),
  );

  function submit(): void {
    if (requireTypedName) {
      const nameProblem = profileConfirmNameProblem(
        confirmName,
        profileName,
        erasing ? "erase" : "delete",
      );
      if (nameProblem) {
        action.setError(nameProblem);
        return;
      }
    }
    const passwordProblem = profileCurrentPasswordProblem(
      currentPassword,
      requiresCurrentPassword,
    );
    if (passwordProblem) {
      action.setError(passwordProblem);
      return;
    }
    void action.run();
  }

  return (
    <ProfileDialog
      title={erasing ? "Erase profile" : "Delete profile"}
      testId={testId}
      confirmLabel={erasing ? "Erase profile" : "Delete profile"}
      confirmBusyLabel={erasing ? "Erasing…" : "Deleting…"}
      busy={action.busy}
      danger
      error={action.error}
      description={
        erasing
          ? profileEraseWarning(profileName)
          : profileDeleteWarning({ name: profileName }, isLastProfile)
      }
      container={container}
      onCancel={onCancel}
      onConfirm={submit}
    >
      {requireTypedName ? (
        <ProfileDialogField
          id={`${testId}-confirm-name`}
          label={`Type “${profileName}” to confirm`}
          value={confirmName}
          maxLength={200}
          disabled={action.busy}
          onChange={setConfirmName}
        />
      ) : null}
      {requiresCurrentPassword ? (
        <ProfileDialogField
          id={`${testId}-current-password`}
          label="Current password"
          type="password"
          autoComplete="current-password"
          value={currentPassword}
          disabled={action.busy}
          onChange={setCurrentPassword}
        />
      ) : null}
    </ProfileDialog>
  );
}
