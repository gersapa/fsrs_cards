import { useEffect } from "react";

import { usePlatform, useServices } from "./PanelServicesContext";
import { helpUrl, type HelpTopic } from "./help";
import styles from "./HelpButton.module.css";

/**
 * The single help affordance used by every dialog.
 *
 * Hovering puts a one-line explanation in the status bar; clicking opens the
 * full topic online. Focus does not emit the hint, so opening a dialog never
 * leaves its explanation on screen until the pointer asks for it. There are no
 * Help buttons in the product.
 */
export function HelpButton({
  topic,
  hint,
  subject,
}: {
  topic: HelpTopic;
  hint: string;
  subject: string;
}) {
  const { events } = useServices();
  const platform = usePlatform();
  const showHint = () => events.emit("status.hint", { text: hint });
  const clearHint = () => events.emit("status.hint", { text: null });
  // A dialog can close while the pointer is still over the button; there is
  // no pointerleave then, so clear the hover hint on unmount.
  useEffect(() => {
    return () => {
      events.emit("status.hint", { text: null });
    };
  }, [events]);
  return (
    <button
      className={styles.button}
      type="button"
      aria-label={`Help for ${subject}`}
      onPointerEnter={showHint}
      onPointerLeave={clearHint}
      onClick={() => {
        clearHint();
        void platform.openExternal(helpUrl(topic));
      }}
    >
      ?
    </button>
  );
}
