import { AssistantChat } from "./AssistantChat";
import styles from "./SecondarySidebar.module.css";

export function SecondarySidebar({
  hidden,
  width,
}: {
  hidden: boolean;
  width: number;
}) {
  return (
    <aside
      id="secondary-sidebar"
      className={styles.sidebar}
      style={{ width, flexBasis: width }}
      aria-label="Assistant sidebar"
      data-testid="secondary-sidebar"
      hidden={hidden}
    >
      <AssistantChat />
    </aside>
  );
}
