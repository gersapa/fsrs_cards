import { useRef } from "react";

import { HelpButton } from "../../shell/HelpButton";
import { useServices } from "../../shell/PanelServicesContext";
import { ProfileManagerBody } from "../../shell/profile/ProfileManagerBody";
import { switchToProfile } from "../../shell/profile/profileSwitch";
import type { PanelProps } from "../../shell/types";
import styles from "./ProfilesPanel.module.css";

/** Desktop-local profile management opened from the Home sidebar. */
export function ProfilesPanel({ instance }: PanelProps) {
  const services = useServices();
  const { profilesManaged } = services;
  const rootRef = useRef<HTMLElement | null>(null);

  return (
    <section
      ref={rootRef}
      className={styles.panel}
      data-testid="profiles-panel"
      aria-label={instance.title}
    >
      <div className={styles.frame}>
        <header className={styles.header}>
          <div className={styles.heading}>
            <p className={styles.eyebrow}>{instance.title}</p>
            <h1 className={styles.title}>Profiles</h1>
            <p className={styles.description}>
              Manage the learners on this computer. Each profile has its own
              cards, settings, media, and backups.
            </p>
          </div>
          <div className={styles.headerActions}>
            <HelpButton
              topic="profiles"
              subject="Profiles"
              hint="Switch, create, rename, password-protect, or delete a desktop profile."
            />
          </div>
        </header>

        <div className={styles.body}>
          {profilesManaged ? (
            <ProfileManagerBody
              platform={services.platform}
              client={services.client}
              container={rootRef.current}
              onSwitch={(profile) => switchToProfile(services, profile)}
              onProfileRenamed={(name) =>
                services.events.emit("profile.renamed", { name })
              }
            />
          ) : (
            <p className={styles.unavailable}>
              Profiles are available only in the desktop app.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
