import { useState } from "react";

import {
  ProfileDialog,
  ProfileDialogField,
  useProfileDialogAction,
} from "./ProfileDialog";
import {
  profileCurrentPasswordProblem,
  profilePasswordProblem,
} from "./profileModel";

export interface ProfilePasswordDialogProps {
  mode: "save" | "remove";
  hasPassword: boolean;
  passwordMinLength: number;
  container?: HTMLElement | null;
  testId: string;
  onCancel(): void;
  onConfirm(input: {
    currentPassword: string | null;
    newPassword: string | null;
  }): Promise<void>;
}

export function ProfilePasswordDialog({
  mode,
  hasPassword,
  passwordMinLength,
  container,
  testId,
  onCancel,
  onConfirm,
}: ProfilePasswordDialogProps) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const removing = mode === "remove";
  const action = useProfileDialogAction(() =>
    onConfirm({
      currentPassword: removing || hasPassword ? currentPassword : null,
      newPassword: removing ? null : newPassword,
    }),
  );

  function submit(): void {
    const currentProblem = profileCurrentPasswordProblem(
      currentPassword,
      (hasPassword && !removing) || removing,
    );
    if (currentProblem) {
      action.setError(currentProblem);
      return;
    }
    if (!removing) {
      const newProblem = profilePasswordProblem(newPassword, passwordMinLength);
      if (newProblem) {
        action.setError(newProblem);
        return;
      }
    }
    void action.run();
  }

  return (
    <ProfileDialog
      title={
        removing
          ? "Remove password"
          : hasPassword
            ? "Change password"
            : "Set password"
      }
      testId={testId}
      confirmLabel={removing ? "Remove password" : "Save password"}
      confirmBusyLabel={removing ? "Removing…" : "Saving…"}
      busy={action.busy}
      danger={removing}
      error={action.error}
      description={
        removing
          ? "The profile will open without a password prompt."
          : `At least ${passwordMinLength} characters. The password protects app access, not the files on disk, and there is no recovery if it is forgotten.`
      }
      container={container}
      onCancel={onCancel}
      onConfirm={submit}
    >
      {hasPassword || removing ? (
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
      {removing ? null : (
        <ProfileDialogField
          id={`${testId}-new-password`}
          label={hasPassword ? "New password" : "Password"}
          type="password"
          autoComplete="new-password"
          value={newPassword}
          disabled={action.busy}
          onChange={setNewPassword}
        />
      )}
    </ProfileDialog>
  );
}
