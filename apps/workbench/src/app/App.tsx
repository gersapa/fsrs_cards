import {
  createFsrsCardsClient,
  FsrsCardsApiError,
  type AuthConfig,
  type AuthUser,
  type FsrsCardsClient,
  type ProfileStatusOut,
} from "@fsrs-cards/api-client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { createPlatformAdapter } from "../platform";
import type { BackendInfo, PlatformAdapter } from "../platform";
import { PanelServicesProvider } from "../shell/PanelServicesContext";
import { SemanticIndexProvider } from "../shell/SemanticIndexProvider";
import { Workbench } from "../shell/Workbench";
import { ProfilePicker } from "../shell/profile/ProfilePicker";
import { ProfileLockScreen } from "../shell/profile/ProfileLockScreen";
import {
  clearUnscopedProfileStorage,
  migrateLegacyProfileStorage,
  setProfileStorageScope,
} from "../shell/profileStorage";
import {
  clearHostedStorageKey,
  sealHostedStorage,
  unlockHostedStorage,
} from "../shell/sealedStorage";
import { resetOverviewScope } from "../shell/overviewScope";
import { resetReviewScope } from "../shell/reviewScope";
import { clearNoteEditorSeed } from "../shell/noteEditorSeed";
import type { PanelServices } from "../shell/types";
import {
  authErrorText,
  classifyProbeFailure,
  selectInitialToken,
  type AuthSource,
} from "./auth";
import { BootScreen } from "./BootScreen";
import { LoginScreen, type LoginValues } from "./LoginScreen";
import { createPanelServices } from "./services";
import { adoptDetectedTimeZone } from "./timeZoneDetection";

type Phase = "booting" | "profiles" | "locked" | "login" | "ready" | "error";

async function unlockHostedAccount(
  client: FsrsCardsClient,
  userId: string,
): Promise<void> {
  try {
    const stored = await client.getStorageKey();
    await unlockHostedStorage(userId, stored.key);
  } catch {
    // No server key configured: the account still works, but sign-out cannot
    // seal local data. The plaintext remains available for the next login.
  }
}

interface AuthState {
  token: string | null;
  source: AuthSource;
  user: AuthUser | null;
}

const EMPTY_AUTH: AuthState = { token: null, source: null, user: null };

export function App() {
  const platform = useMemo<PlatformAdapter>(() => createPlatformAdapter(), []);
  const [backend, setBackend] = useState<BackendInfo | null>(null);
  const [config, setConfig] = useState<AuthConfig | null>(null);
  const [auth, setAuth] = useState<AuthState>(EMPTY_AUTH);
  const [services, setServices] = useState<PanelServices | null>(null);
  const [lockedProfile, setLockedProfile] = useState<{
    client: FsrsCardsClient;
    status: ProfileStatusOut;
  } | null>(null);
  const [phase, setPhase] = useState<Phase>("booting");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const configRef = useRef<AuthConfig | null>(null);
  const unauthorizedGuard = useRef(false);
  const authEpochRef = useRef(0);
  const authRef = useRef<AuthState>(EMPTY_AUTH);
  const servicesRef = useRef<PanelServices | null>(null);

  useEffect(() => {
    authRef.current = auth;
  }, [auth]);

  useEffect(() => {
    servicesRef.current = services;
  }, [services]);

  const handleUnauthorized = useCallback((): void => {
    if (unauthorizedGuard.current) {
      return;
    }
    unauthorizedGuard.current = true;
    // A fast re-login bumps the epoch; the stale cleanup must not seal or clear
    // the storage key that belongs to the new session.
    const epoch = ++authEpochRef.current;
    const user = authRef.current.user;
    const client = servicesRef.current?.client;
    if (user && !user.is_local && client) {
      void (async () => {
        const stillCurrent = (): boolean => authEpochRef.current === epoch;
        if (!(await sealHostedStorage(user.user_id))) {
          if (!stillCurrent()) {
            return;
          }
          await unlockHostedAccount(client, user.user_id);
          if (!stillCurrent()) {
            return;
          }
          await sealHostedStorage(user.user_id);
        }
        if (stillCurrent()) {
          clearHostedStorageKey();
        }
      })().catch(() => undefined);
    }
    platform.setSessionToken(null);
    setProfileStorageScope(null, false);
    setServices(null);
    setAuth(EMPTY_AUTH);
    const loginEnabled = configRef.current?.login_enabled ?? false;
    setPhase(loginEnabled && platform.canLogin ? "login" : "error");
    if (!loginEnabled || !platform.canLogin) {
      setErrorMessage("Your session expired.");
    }
    setTimeout(() => {
      unauthorizedGuard.current = false;
    }, 0);
  }, [platform]);

  useEffect(() => {
    let cancelled = false;
    setPhase("booting");
    setServices(null);
    setBackend(null);
    setConfig(null);
    setAuth(EMPTY_AUTH);
    setLockedProfile(null);
    setErrorMessage(null);
    setLoginError(null);
    setBusy(false);
    configRef.current = null;
    unauthorizedGuard.current = false;
    setProfileStorageScope(null, false);

    async function boot(): Promise<void> {
      const info = await platform.resolveBackend();
      if (cancelled) {
        return;
      }
      setBackend(info);
      if (info.status === "profiles") {
        setPhase("profiles");
        return;
      }
      if (info.status !== "ready") {
        setErrorMessage(info.error ?? "The backend is unavailable.");
        setPhase("error");
        return;
      }

      const probe = createFsrsCardsClient({ baseUrl: info.baseUrl });
      let authConfig: AuthConfig;
      try {
        authConfig = await probe.getAuthConfig();
      } catch (error) {
        if (!cancelled) {
          setErrorMessage(authErrorText(error));
          setPhase("error");
        }
        return;
      }
      if (cancelled) {
        return;
      }
      configRef.current = authConfig;
      setConfig(authConfig);

      if (!authConfig.login_enabled && platform.canLogin) {
        platform.setSessionToken(null);
      }
      const stored = platform.canLogin ? platform.getSessionToken() : null;
      const selected = selectInitialToken(
        info,
        stored,
        platform.canLogin,
        authConfig.login_enabled,
      );

      const client = createFsrsCardsClient({
        baseUrl: info.baseUrl,
        authToken: selected.token ?? undefined,
      });
      // The profile registry hint is independent of the HTTP probes; start it
      // now so it is normally resolved by the time the workbench is ready.
      const profilesPromise =
        platform.canManageProfiles && (info.profilesManaged ?? false)
          ? platform.listProfiles().catch(() => null)
          : null;
      if (platform.canManageProfiles && authConfig.auth_mode === "local") {
        try {
          const profileStatus = await client.getProfileStatus();
          if (cancelled) {
            return;
          }
          if (info.profileId) {
            // A picker hint only; never gate readiness on the registry write.
            void platform
              .syncProfileIdentity(
                info.profileId,
                profileStatus.display_name,
                profileStatus.has_password,
              )
              .catch(() => {
                // The backend remains authoritative for the profile name.
              });
          }
          if (profileStatus.locked) {
            setLockedProfile({ client, status: profileStatus });
            setPhase("locked");
            return;
          }
        } catch {
          // Fall through to me(); the normal error path reports the failure.
        }
      }
      try {
        const user = await client.me();
        if (cancelled) {
          return;
        }
        if ((info.profilesManaged ?? false) && user.is_local) {
          let known = false;
          let legacyDefault = false;
          try {
            const profiles =
              (await profilesPromise) ?? (await platform.listProfiles());
            legacyDefault =
              profiles.profiles.find(
                (profile) => profile.id === profiles.activeProfileId,
              )?.legacyDefault ?? false;
            known = true;
          } catch {
            // The registry hint is best effort. Keep the old unscoped behavior
            // for this session and retry on the next launch.
          }
          if (cancelled) {
            return;
          }
          if (!known) {
            setProfileStorageScope(null, false);
          } else {
            const migrated = legacyDefault
              ? migrateLegacyProfileStorage(user.user_id)
              : true;
            setProfileStorageScope(user.user_id, migrated);
          }
        } else if (!user.is_local) {
          setProfileStorageScope(user.user_id, true);
        } else {
          setProfileStorageScope(null, false);
        }
        // A profile that has never saved settings starts on the seeded UTC
        // value; adopt the device zone once so its study days match the user's
        // local calendar. Any saved version is left alone.
        try {
          await adoptDetectedTimeZone(client);
        } catch {
          // Best effort; the seeded UTC zone stays in place.
        }
        if (cancelled) {
          return;
        }
        setAuth({ token: selected.token, source: selected.source, user });
        const panelServices = createPanelServices(
          { baseUrl: info.baseUrl, token: selected.token ?? undefined },
          platform,
          {
            ...(selected.source === "session"
              ? { onUnauthorized: handleUnauthorized }
              : {}),
            profilesManaged: info.profilesManaged ?? false,
          },
        );
        if (!user.is_local) {
          await unlockHostedAccount(panelServices.client, user.user_id);
        } else {
          clearHostedStorageKey();
        }
        setServices(panelServices);
        setPhase("ready");
      } catch (error) {
        if (cancelled) {
          return;
        }
        if (error instanceof FsrsCardsApiError && error.status === 401) {
          if (selected.source === "session") {
            platform.setSessionToken(null);
          }
          if (
            classifyProbeFailure({
              status: error.status,
              canLogin: platform.canLogin,
              loginEnabled: authConfig.login_enabled,
            }) === "login"
          ) {
            setPhase("login");
            return;
          }
        }
        setErrorMessage(authErrorText(error));
        setPhase("error");
      }
    }

    void boot();
    return () => {
      cancelled = true;
    };
  }, [platform, attempt, handleUnauthorized]);

  async function submit(
    mode: "login" | "register",
    values: LoginValues,
  ): Promise<void> {
    if (!backend) {
      return;
    }
    authEpochRef.current += 1;
    setBusy(true);
    setLoginError(null);
    const client = createFsrsCardsClient({ baseUrl: backend.baseUrl });
    try {
      const token =
        mode === "login"
          ? await client.login({
              email: values.email,
              password: values.password,
            })
          : await client.register({
              email: values.email,
              password: values.password,
              display_name: values.displayName,
            });
      if (platform.canLogin) {
        platform.setSessionToken(token.access_token);
      }
      unauthorizedGuard.current = false;
      setAuth({
        token: token.access_token,
        source: "session",
        user: token.user,
      });
      setProfileStorageScope(
        token.user.is_local ? null : token.user.user_id,
        !token.user.is_local,
      );
      const panelServices = createPanelServices(
        { baseUrl: backend.baseUrl, token: token.access_token },
        platform,
        { onUnauthorized: handleUnauthorized },
      );
      if (!token.user.is_local) {
        await unlockHostedAccount(panelServices.client, token.user.user_id);
      } else {
        clearHostedStorageKey();
      }
      try {
        await adoptDetectedTimeZone(panelServices.client);
      } catch {
        // Best effort; the seeded UTC zone stays in place.
      }
      setServices(panelServices);
      setPhase("ready");
    } catch (error) {
      setLoginError(authErrorText(error));
    } finally {
      setBusy(false);
    }
  }

  async function signOut(): Promise<void> {
    authEpochRef.current += 1;
    const client = services?.client;
    const hosted = auth.user !== null && !auth.user.is_local;
    if (hosted && client && auth.user) {
      // Fetch the key again while the token is still valid, then encrypt the
      // account's local data before the session is cleared.
      try {
        await unlockHostedAccount(client, auth.user.user_id);
        await sealHostedStorage(auth.user.user_id);
      } catch {
        // A sealing failure must not block sign-out; the plaintext fallback is
        // documented for deployments without STORAGE_KEY_SECRET.
      }
    }
    if (client) {
      try {
        await client.logout();
      } catch {
        // Local logout still clears the stored session.
      }
    }
    platform.setSessionToken(null);
    if (hosted) {
      clearUnscopedProfileStorage();
    }
    clearHostedStorageKey();
    resetOverviewScope();
    resetReviewScope();
    clearNoteEditorSeed();
    setProfileStorageScope(null, false);
    setServices(null);
    setAuth(EMPTY_AUTH);
    const loginEnabled = configRef.current?.login_enabled ?? false;
    setPhase(loginEnabled && platform.canLogin ? "login" : "error");
  }

  async function retry(): Promise<void> {
    await platform.restartBackend().catch(() => undefined);
    setAttempt((value) => value + 1);
  }

  if (phase === "locked" && lockedProfile) {
    const profileId = backend?.profileId ?? null;
    return (
      <ProfileLockScreen
        client={lockedProfile.client}
        status={lockedProfile.status}
        profileId={profileId}
        profilesManaged={backend?.profilesManaged ?? false}
        onUnlocked={() => setAttempt((value) => value + 1)}
        onChooseProfile={async () => {
          await platform.showProfilePicker();
          setAttempt((value) => value + 1);
        }}
        onErase={async (confirmName) => {
          if (!profileId) {
            throw new Error("The profile identity is unavailable.");
          }
          await platform.eraseProfile(profileId, confirmName);
          window.location.reload();
        }}
      />
    );
  }

  if (phase === "profiles" && backend) {
    return (
      <ProfilePicker
        platform={platform}
        mode="full"
        onSwitch={async (profile) => {
          await platform.switchProfile(profile.id);
          window.location.reload();
        }}
      />
    );
  }

  if (phase === "ready" && services && backend && auth.user) {
    return (
      <PanelServicesProvider services={services}>
        <SemanticIndexProvider userId={auth.user.user_id}>
          <Workbench
            services={services}
            user={auth.user}
            onSignOut={
              auth.source === "session" ? () => void signOut() : undefined
            }
          />
        </SemanticIndexProvider>
      </PanelServicesProvider>
    );
  }

  if (phase === "login" && backend && config) {
    return (
      <LoginScreen
        busy={busy}
        config={config}
        error={loginError}
        onClearError={() => setLoginError(null)}
        onSubmit={(mode, values) => void submit(mode, values)}
      />
    );
  }

  const errorInfo: BackendInfo | undefined = backend
    ? {
        ...backend,
        status: phase === "error" ? "error" : backend.status,
        error: phase === "error" ? (errorMessage ?? backend.error) : backend.error,
      }
    : errorMessage
      ? { status: "error", baseUrl: "", error: errorMessage }
      : undefined;
  const logPath = errorInfo?.logPath;

  return (
    <BootScreen
      status={phase === "error" ? "error" : "starting"}
      info={errorInfo}
      onChooseProfile={
        platform.canManageProfiles &&
        (backend?.profilesManaged ?? false) &&
        phase === "error"
          ? () => {
              void platform.showProfilePicker().then(
                () => setAttempt((value) => value + 1),
                (error: unknown) => setErrorMessage(String(error)),
              );
            }
          : undefined
      }
      onRetry={phase === "error" ? () => void retry() : undefined}
      onReveal={
        logPath
          ? () => {
              void platform.revealPath(logPath);
            }
          : undefined
      }
    />
  );
}
