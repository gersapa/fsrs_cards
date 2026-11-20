import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import { isTauri } from "../platform";
import {
  SemanticIndexController,
  type SemanticIndexTiming,
} from "./semanticIndexer";
import { useServices } from "./PanelServicesContext";
import { profileStorage } from "./profileStorage";
import {
  getSearchPrefs,
  subscribeSearchPrefs,
} from "./searchPreferences";

declare global {
  // eslint-disable-next-line no-var
  var __FSRS_SEMANTIC_INDEX_TIMING__:
    | Partial<SemanticIndexTiming>
    | undefined;
  // eslint-disable-next-line no-var
  var __FSRS_SEMANTIC_INDEX_DISABLED__: boolean | undefined;
}

export interface SemanticIndexControls {
  state: ReturnType<SemanticIndexController["getSnapshot"]>;
  refresh: () => Promise<void>;
  startManual: () => Promise<void>;
  stop: () => void;
  rebuild: () => Promise<void>;
  openDialog: () => void;
  closeDialog: () => void;
}

const SemanticIndexContext = createContext<SemanticIndexControls | null>(null);

function devTiming(): Partial<SemanticIndexTiming> | undefined {
  if (!import.meta.env.DEV) {
    return undefined;
  }
  return globalThis.__FSRS_SEMANTIC_INDEX_TIMING__;
}

function autoIndexEnabled(): boolean {
  if (import.meta.env.DEV && globalThis.__FSRS_SEMANTIC_INDEX_DISABLED__) {
    return false;
  }
  return getSearchPrefs().autoIndexEnabled;
}

export function SemanticIndexProvider({
  userId,
  children,
}: {
  userId: string;
  children: ReactNode;
}) {
  const { client, events } = useServices();
  const controller = useMemo(
    () =>
      new SemanticIndexController({
        client,
        events,
        storage: profileStorage(),
        getAutoEnabled: autoIndexEnabled,
        subscribeAutoEnabled: subscribeSearchPrefs,
        pauseWhenHidden: !isTauri(),
        timing: devTiming(),
      }),
    [client, events, userId],
  );

  useEffect(() => {
    controller.start();
    // StrictMode remounts effects in development; stop is reversible, dispose is not.
    return () => controller.stop();
  }, [controller]);

  const state = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot,
  );

  const controls = useMemo<SemanticIndexControls>(
    () => ({
      state,
      refresh: () => controller.refreshStatus(),
      startManual: () => controller.startManual(),
      stop: () => controller.stopRun(),
      rebuild: () => controller.rebuild(),
      openDialog: () => controller.openDialog(),
      closeDialog: () => controller.closeDialog(),
    }),
    [controller, state],
  );

  return (
    <SemanticIndexContext.Provider value={controls}>
      {children}
    </SemanticIndexContext.Provider>
  );
}

export function useSemanticIndex(): SemanticIndexControls {
  const controls = useContext(SemanticIndexContext);
  if (!controls) {
    throw new Error(
      "useSemanticIndex must be used inside SemanticIndexProvider.",
    );
  }
  return controls;
}
