import type { AuthUser } from "@fsrs-cards/api-client";
import {
  DockviewReact,
  type DockviewApi,
  type DockviewReadyEvent,
  type IDockviewPanelProps,
} from "dockview-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { ActivityBar } from "./ActivityBar";
import { CommandPalette, type WorkbenchCommand } from "./CommandPalette";
import { ContextualSidebar } from "./ContextualSidebar";
import { defaultLayout, migrateLayout } from "./layout/migrate";
import type { ActivityId, Layout } from "./layout/schema";
import { loadLayout, saveLayout } from "./layout/storage";
import { PANEL_REGISTRY, createPanelInstance } from "./panelRegistry";
import { StatusBar } from "./StatusBar";
import type { PanelInstance, PanelServices, PanelType } from "./types";
import styles from "./Workbench.module.css";

type DockviewPanelParams = { instance: PanelInstance };

function PanelHost(props: IDockviewPanelProps) {
  const { instance } = props.params as DockviewPanelParams;
  const Component = PANEL_REGISTRY[instance.type].component;
  return <Component instance={instance} />;
}

const dockviewComponents = {
  welcome: PanelHost,
  notes: PanelHost,
  browser: PanelHost,
  review: PanelHost,
  history: PanelHost,
  statistics: PanelHost,
  settings: PanelHost,
  weighted: PanelHost,
  planner: PanelHost,
  transfer: PanelHost,
};

const ACTIVITY_PANEL: Record<ActivityId, PanelType> = {
  home: "welcome",
  library: "notes",
  review: "review",
  statistics: "statistics",
  planner: "planner",
};

export function Workbench({
  services,
  user,
  onSignOut,
}: {
  services: PanelServices;
  user?: AuthUser | null;
  onSignOut?: () => void;
}) {
  const apiRef = useRef<DockviewApi | null>(null);
  const panelsRef = useRef<PanelInstance[]>([]);
  const activePanelRef = useRef<string | null>(null);
  const activityRef = useRef<ActivityId>("home");
  const sidebarRef = useRef(true);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [panels, setPanelsState] = useState<PanelInstance[]>([]);
  const [activePanelId, setActivePanelId] = useState<string | null>(null);
  const [activity, setActivityState] = useState<ActivityId>("home");
  const [sidebarOpen, setSidebarOpenState] = useState(true);
  const [paletteOpen, setPaletteOpen] = useState(false);

  const setPanels = useCallback((next: PanelInstance[]) => {
    panelsRef.current = next;
    setPanelsState(next);
  }, []);

  const setActivePanel = useCallback((next: string | null) => {
    activePanelRef.current = next;
    setActivePanelId(next);
  }, []);

  const setActivity = useCallback((next: ActivityId) => {
    activityRef.current = next;
    setActivityState(next);
  }, []);

  const setSidebarOpen = useCallback((next: boolean) => {
    sidebarRef.current = next;
    setSidebarOpenState(next);
  }, []);

  const buildLayout = useCallback(
    (): Layout => ({
      version: 1,
      panels: panelsRef.current,
      activePanelId: activePanelRef.current,
      dockview: apiRef.current?.toJSON() ?? null,
      shell: {
        activity: activityRef.current,
        sidebarOpen: sidebarRef.current,
      },
    }),
    [],
  );

  const saveNow = useCallback(() => {
    if (panelsRef.current.length === 0) {
      return;
    }
    saveLayout(buildLayout());
  }, [buildLayout]);

  const scheduleSave = useCallback(() => {
    if (saveTimer.current) {
      clearTimeout(saveTimer.current);
    }
    saveTimer.current = setTimeout(saveNow, 250);
  }, [saveNow]);

  useEffect(() => {
    return () => {
      if (saveTimer.current) {
        clearTimeout(saveTimer.current);
      }
      saveNow();
    };
  }, [saveNow]);

  useEffect(() => {
    function onBeforeUnload() {
      saveNow();
    }
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [saveNow]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const addPanel = useCallback(
    (type: PanelType) => {
      const api = apiRef.current;
      if (!api) {
        return;
      }
      const instance = createPanelInstance(type);
      api.addPanel({
        id: instance.id,
        component: instance.type,
        title: instance.title,
        params: { instance },
      });
      setPanels([...panelsRef.current, instance]);
      setActivePanel(instance.id);
      scheduleSave();
    },
    [scheduleSave, setActivePanel, setPanels],
  );

  const focusPanel = useCallback(
    (panelId: string) => {
      apiRef.current?.getPanel(panelId)?.api.setActive();
      setActivePanel(panelId);
    },
    [setActivePanel],
  );

  const selectActivity = useCallback(
    (next: ActivityId) => {
      setActivity(next);
      const panelType = ACTIVITY_PANEL[next];
      const existing = panelsRef.current.find((panel) => panel.type === panelType);
      if (existing) {
        focusPanel(existing.id);
      } else {
        addPanel(panelType);
      }
    },
    [addPanel, focusPanel, setActivity],
  );

  const requestReview = useCallback(() => {
    const existing = panelsRef.current.find((panel) => panel.type === "review");
    if (existing) {
      focusPanel(existing.id);
    } else {
      addPanel("review");
    }
  }, [addPanel, focusPanel]);

  useEffect(() => {
    return services.events.on("review.requested", requestReview);
  }, [requestReview, services.events]);

  const resetLayout = useCallback(() => {
    const api = apiRef.current;
    if (!api) {
      return;
    }
    api.clear();
    const next = defaultLayout();
    setPanels(next.panels);
    setActivePanel(next.activePanelId);
    setActivity(next.shell.activity);
    setSidebarOpen(next.shell.sidebarOpen);
    for (const panel of next.panels) {
      api.addPanel({
        id: panel.id,
        component: panel.type,
        title: panel.title,
        params: { instance: panel },
      });
    }
    scheduleSave();
  }, [scheduleSave, setActivity, setPanels, setSidebarOpen]);

  const onReady = useCallback(
    (event: DockviewReadyEvent) => {
      apiRef.current = event.api;
      const initial = migrateLayout(loadLayout()) ?? defaultLayout();
      setPanels(initial.panels);
      setActivePanel(initial.activePanelId);
      setActivity(initial.shell.activity);
      setSidebarOpen(initial.shell.sidebarOpen);

      let restored = false;
      if (initial.dockview) {
        try {
          event.api.fromJSON(initial.dockview as Parameters<typeof event.api.fromJSON>[0]);
          restored = true;
        } catch {
          restored = false;
        }
      }
      if (!restored) {
        for (const panel of initial.panels) {
          event.api.addPanel({
            id: panel.id,
            component: panel.type,
            title: panel.title,
            params: { instance: panel },
          });
        }
      }

      event.api.onDidActivePanelChange((change) => {
        setActivePanel(change.panel?.id ?? null);
      });
      event.api.onDidRemovePanel((panel) => {
        setPanels(panelsRef.current.filter((candidate) => candidate.id !== panel.id));
        scheduleSave();
      });
      event.api.onDidLayoutChange(() => scheduleSave());
    },
    [scheduleSave, setActivity, setPanels, setSidebarOpen],
  );

  const commands = useMemo<WorkbenchCommand[]>(
    () => [
      {
        id: "panel.add.welcome",
        label: "Add Welcome panel",
        group: "Panels",
        run: () => addPanel("welcome"),
      },
      {
        id: "panel.add.notes",
        label: "Add Notes panel",
        group: "Panels",
        run: () => addPanel("notes"),
      },
      {
        id: "panel.add.browser",
        label: "Add Browse & Start panel",
        group: "Panels",
        run: () => addPanel("browser"),
      },
      {
        id: "panel.add.review",
        label: "Add Review panel",
        group: "Panels",
        run: () => addPanel("review"),
      },
      {
        id: "panel.add.history",
        label: "Add Session History panel",
        group: "Panels",
        run: () => addPanel("history"),
      },
      {
        id: "panel.add.statistics",
        label: "Add Statistics panel",
        group: "Panels",
        run: () => addPanel("statistics"),
      },
      {
        id: "panel.add.settings",
        label: "Add Settings panel",
        group: "Panels",
        run: () => addPanel("settings"),
      },
      {
        id: "panel.add.weighted",
        label: "Add Weighted Review panel",
        group: "Panels",
        run: () => addPanel("weighted"),
      },
      {
        id: "panel.add.planner",
        label: "Add Planner panel",
        group: "Panels",
        run: () => addPanel("planner"),
      },
      {
        id: "panel.add.transfer",
        label: "Add Import / Export panel",
        group: "Panels",
        run: () => addPanel("transfer"),
      },
      ...panels.map((panel) => ({
        id: `panel.focus.${panel.id}`,
        label: `Focus ${panel.title}`,
        group: "Panels",
        run: () => focusPanel(panel.id),
      })),
      {
        id: "workspace.toggleSidebar",
        label: "Toggle sidebar",
        group: "Workspace",
        run: () => setSidebarOpen(!sidebarRef.current),
      },
      {
        id: "workspace.reset",
        label: "Reset layout",
        group: "Workspace",
        run: resetLayout,
      },
      ...(user && onSignOut
        ? [
            {
              id: "account.signOut",
              label: "Sign out",
              group: "Account",
              run: onSignOut,
            },
          ]
        : []),
    ],
    [addPanel, focusPanel, panels, resetLayout, setSidebarOpen, user, onSignOut],
  );

  const activeTitle = panels.find((panel) => panel.id === activePanelId)?.title ?? "Welcome";

  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <span className={styles.brand}>FSRS Cards</span>
        <span className={styles.subtitle}>
          {user && !user.is_local ? "Hosted library" : "Local library"}
        </span>
        <span className={styles.spacer} />
        {user && !user.is_local ? (
          <span className={styles.account}>{user.display_name}</span>
        ) : null}
        {onSignOut ? (
          <button
            className={styles.commandButton}
            type="button"
            onClick={onSignOut}
          >
            Sign out
          </button>
        ) : null}
        <button
          className={styles.commandButton}
          type="button"
          onClick={() => setPaletteOpen(true)}
        >
          Commands <kbd>Ctrl K</kbd>
        </button>
      </header>
      <div className={styles.body}>
        <ActivityBar active={activity} onSelect={selectActivity} />
        {sidebarOpen ? (
          <ContextualSidebar
            activity={activity}
            onAddPanel={addPanel}
            onResetLayout={resetLayout}
            onOpenPalette={() => setPaletteOpen(true)}
          />
        ) : null}
        <div className={styles.dock}>
          <DockviewReact
            components={dockviewComponents}
            onReady={onReady}
            className="dockview-theme-dark"
          />
        </div>
      </div>
      <StatusBar activeTitle={activeTitle} />
      {paletteOpen ? (
        <CommandPalette commands={commands} onClose={() => setPaletteOpen(false)} />
      ) : null}
    </div>
  );
}
