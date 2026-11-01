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
      aria-label="Secondary sidebar"
      data-testid="secondary-sidebar"
      hidden={hidden}
    >
      <section className={styles.section}>
        <h2 className={styles.heading}>Secondary</h2>
        <p className={styles.note}>Auxiliary panels will live here.</p>
      </section>
    </aside>
  );
}
