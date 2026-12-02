import type {
  AutomationTokenCreatedOut,
  AutomationTokenOut,
} from "@fsrs-cards/api-client";
import { useCallback, useEffect, useState } from "react";

import { HelpButton } from "../../shell/HelpButton";
import { NumberInput } from "../../shell/NumberInput";
import { useServices } from "../../shell/PanelServicesContext";
import styles from "./AutomationTokensSection.module.css";

function configText(apiUrl: string, token: string): string {
  return JSON.stringify(
    {
      mcpServers: {
        "fsrs-cards": {
          command: "uv",
          args: [
            "run",
            "--project",
            "<path-to-fsrs_cards>/apps/api",
            "python",
            "scripts/assistant_mcp.py",
          ],
          env: {
            FSRS_CARDS_API_URL: apiUrl,
            FSRS_CARDS_AUTOMATION_TOKEN: token,
          },
        },
      },
    },
    null,
    2,
  );
}

export function AutomationTokensSection() {
  const { client, platform } = useServices();
  const [tokens, setTokens] = useState<AutomationTokenOut[]>([]);
  const [created, setCreated] = useState<AutomationTokenCreatedOut | null>(
    null,
  );
  const [name, setName] = useState("External assistant");
  const [scope, setScope] = useState<"read" | "propose">("read");
  const [hours, setHours] = useState(24);
  const [apiUrl, setApiUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    try {
      const [nextTokens, backend] = await Promise.all([
        client.listAutomationTokens(),
        platform.resolveBackend(),
      ]);
      setTokens(nextTokens);
      const base = backend.baseUrl;
      setApiUrl(
        base.startsWith("/")
          ? `${window.location.origin}${base}`
          : base,
      );
      setError(null);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not load automation tokens.",
      );
    }
  }, [client, platform]);

  useEffect(() => {
    void load();
  }, [load]);

  async function create() {
    setBusy(true);
    setError(null);
    setCopied(false);
    try {
      const next = await client.createAutomationToken({
        name: name.trim() || "External assistant",
        scopes: scope === "propose" ? ["read", "propose"] : ["read"],
        expires_in_hours: hours,
      });
      setCreated(next);
      await load();
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not create the token.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function revoke(tokenId: string) {
    setBusy(true);
    setError(null);
    try {
      await client.revokeAutomationToken(tokenId);
      if (created?.token_id === tokenId) {
        setCreated(null);
      }
      await load();
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not revoke the token.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function copyConfig() {
    if (!created) {
      return;
    }
    try {
      await navigator.clipboard.writeText(
        configText(apiUrl, created.token),
      );
      setCopied(true);
    } catch {
      setError("Could not copy the configuration.");
    }
  }

  return (
    <section
      className={styles.section}
      data-testid="external-assistant-settings"
    >
      <h2>
        External assistant{" "}
        <HelpButton
          topic="assistant"
          subject="external assistant"
          hint="Create and revoke scoped tokens for the external assistant bridge."
        />
      </h2>
      <p className={styles.hint}>
        Create a scoped token for a local MCP client such as Claude Desktop.
        The token can read and, if allowed, draft notes in the AI Inbox. It can
        never approve, delete, schedule, or change settings. The app must be
        running for the bridge to work.
      </p>

      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}

      <div className={styles.form}>
        <label>
          Name
          <input
            value={name}
            maxLength={100}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <label>
          Access
          <select
            value={scope}
            onChange={(event) =>
              setScope(event.target.value as "read" | "propose")
            }
          >
            <option value="read">Read only</option>
            <option value="propose">Read and propose</option>
          </select>
        </label>
        <label>
          Expires in hours
          <NumberInput
            min={1}
            max={720}
            value={hours}
            fallback={24}
            onChange={(value) => setHours(value)}
          />
        </label>
        <button
          type="button"
          className={styles.primary}
          disabled={busy}
          onClick={() => void create()}
        >
          Create token
        </button>
      </div>

      {created ? (
        <div className={styles.created}>
          <p className={styles.createdTitle}>
            Token created. Copy it now; it is shown only once.
          </p>
          <code className={styles.token}>{created.token}</code>
          <div className={styles.actions}>
            <button
              type="button"
              className={styles.secondary}
              onClick={() => void copyConfig()}
            >
              {copied ? "Copied" : "Copy MCP configuration"}
            </button>
            <button
              type="button"
              className={styles.secondary}
              onClick={() => setCreated(null)}
            >
              Hide
            </button>
          </div>
          <pre className={styles.config}>
            {configText(apiUrl, created.token)}
          </pre>
        </div>
      ) : null}

      {tokens.length === 0 ? (
        <p className={styles.empty}>No automation tokens yet.</p>
      ) : (
        <ul className={styles.list}>
          {tokens.map((token) => (
            <li key={token.token_id} className={styles.row}>
              <div>
                <strong>{token.name}</strong>
                <span className={styles.meta}>
                  {token.token_prefix}… · {token.scopes.join(" + ")} · expires{" "}
                  {new Date(token.expires_at).toLocaleString()}
                  {token.last_used_at
                    ? ` · last used ${new Date(
                        token.last_used_at,
                      ).toLocaleString()}`
                    : ""}
                  {token.revoked_at ? " · revoked" : ""}
                </span>
              </div>
              <button
                type="button"
                className={styles.danger}
                disabled={busy || token.revoked_at !== null}
                onClick={() => void revoke(token.token_id)}
              >
                Revoke
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
