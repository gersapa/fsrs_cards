import { useState } from "react";

import {
  ProfileDialog,
  ProfileDialogField,
  useProfileDialogAction,
} from "./ProfileDialog";
import {
  profileCurrentPasswordProblem,
  validateProfileName,
} from "./profileModel";

export interface ProfileNameDialogProps {
  mode: "create" | "rename";
  initialName?: string;
  requiresCurrentPassword?: boolean;
  container?: HTMLElement | null;
  testId: string;
  onCancel(): void;
  onConfirm(input: {
    name: string;
    currentPassword: string | null;
  }): Promise<void>;
}

export function ProfileNameDialog({
  mode,
  initialName = "",
  requiresCurrentPassword = false,
  container,
  testId,
  onCancel,
  onConfirm,
}: ProfileNameDialogProps) {
  const [name, setName] = useState(initialName);
  const [currentPassword, setCurrentPassword] = useState("");
  const action = useProfileDialogAction(() =>
    onConfirm({
      name: name.trim(),
      currentPassword: requiresCurrentPassword ? currentPassword : null,
    }),
  );
  const creating = mode === "create";

  function submit(): void {
    const nameProblem = validateProfileName(name);
    if (nameProblem) {
      action.setError(nameProblem);
      return;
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
      title={creating ? "Create profile" : "Rename profile"}
      testId={testId}
      confirmLabel={creating ? "Create profile" : "Rename"}
      confirmBusyLabel={creating ? "Creating…" : "Renaming…"}
      busy={action.busy}
      error={action.error}
      container={container}
      onCancel={onCancel}
      onConfirm={submit}
    >
      <ProfileDialogField
        id={`${testId}-name`}
        label="Profile name"
        value={name}
        maxLength={200}
        disabled={action.busy}
        onChange={setName}
      />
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
