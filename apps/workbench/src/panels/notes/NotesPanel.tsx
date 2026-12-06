import { NoteEditor } from "../../noteEditor/NoteEditor";
import type { PanelProps } from "../../shell/types";

/**
 * The Notes dockview panel. The editor itself lives in ``noteEditor/`` so the
 * card browser can embed the same editing surface in its collapsible pane.
 */
export function NotesPanel({ instance, active }: PanelProps) {
  return <NoteEditor instance={instance} active={active} assistantContext />;
}
