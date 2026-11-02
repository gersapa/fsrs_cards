import { usePlatform, useServices } from "./PanelServicesContext";
import { helpUrl, type HelpTopic } from "./help";
import styles from "./HelpButton.module.css";

/**
 * The single help affordance used by every dialog.
 *
 * Hovering or focusing puts a one-line explanation in the status bar; clicking
 * opens the full topic online. There are no Help buttons in the product.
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
  return (
    <button
      className={styles.button}
      type="button"
      aria-label={`Help for ${subject}`}
      title={hint}
      onPointerEnter={showHint}
      onPointerLeave={clearHint}
      onFocus={showHint}
      onBlur={clearHint}
      onClick={() => {
        clearHint();
        void platform.openExternal(helpUrl(topic));
      }}
    >
      ?
    </button>
  );
}
