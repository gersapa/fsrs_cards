import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

const password = "correct horse battery staple";
const suffix = Date.now();
const emailA = `two-account-a-${suffix}@example.com`;
const emailB = `two-account-b-${suffix}@example.com`;
const secretFront = `A secret note ${suffix}`;
const deckName = `A private deck ${suffix}`;
const sessionKey = "fsrs-cards.session.token.v1";

async function register(
  page: Page,
  email: string,
  displayName: string,
): Promise<void> {
  await expect(page.getByTestId("login-screen")).toBeVisible();
  await page.getByTestId("auth-toggle-register").click();
  await page.getByTestId("auth-email").fill(email);
  await page.getByTestId("auth-display-name").fill(displayName);
  await page.getByTestId("auth-password").fill(password);
  await page.getByTestId("auth-submit").click();
  await expect(page.getByTestId("welcome-panel")).toBeVisible();
}

async function signIn(page: Page, email: string): Promise<void> {
  await expect(page.getByTestId("login-screen")).toBeVisible();
  await page.getByTestId("auth-email").fill(email);
  await page.getByTestId("auth-password").fill(password);
  await page.getByTestId("auth-submit").click();
  await expect(page.getByTestId("welcome-panel")).toBeVisible();
}

async function signOut(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByTestId("login-screen")).toBeVisible();
}

async function token(page: Page): Promise<string> {
  const value = await page.evaluate(
    (key) => localStorage.getItem(key),
    sessionKey,
  );
  expect(value).toBeTruthy();
  return value as string;
}

function headers(tokenValue: string): { Authorization: string } {
  return { Authorization: `Bearer ${tokenValue}` };
}

test("two hosted accounts cannot see each other's data", async ({
  page,
  request,
}) => {
  await page.goto("/");
  await expect(page.getByTestId("login-screen")).toBeVisible();
  expect(
    await page.evaluate((key) => localStorage.getItem(key), sessionKey),
  ).toBeNull();

  await register(page, emailA, "Account A");
  const tokenA = await token(page);

  const decks = (await (
    await request.get("/api/v1/decks", { headers: headers(tokenA) })
  ).json()) as Array<{ preset_id: string }>;
  const deck = (await (
    await request.post("/api/v1/decks", {
      headers: headers(tokenA),
      data: { name: deckName, preset_id: decks[0]!.preset_id },
    })
  ).json()) as { deck_id: string };
  const created = await request.post("/api/v1/notes", {
    headers: headers(tokenA),
    data: {
      note_type: "basic",
      deck_id: deck.deck_id,
      fields: { front: secretFront, back: "Only A can see this" },
    },
  });
  expect(created.ok()).toBeTruthy();

  const backups = await request.get("/api/v1/maintenance/backups", {
    headers: headers(tokenA),
  });
  expect(backups.ok()).toBeTruthy();
  expect(((await backups.json()) as { supported: boolean }).supported).toBe(
    false,
  );

  const meA = (await (
    await request.get("/api/v1/auth/me", { headers: headers(tokenA) })
  ).json()) as { user_id: string };
  const aKeyName = `fsrs-cards.profile.${meA.user_id}.fsrs-cards.assistant.api-key.v1`;
  await page.evaluate(
    ({ key, value }) => localStorage.setItem(key, value),
    { key: aKeyName, value: "sk-a-secret" },
  );

  await signOut(page);
  const plaintextAfterSignOut = await page.evaluate(
    (key) => localStorage.getItem(key),
    aKeyName,
  );
  expect(plaintextAfterSignOut).toBeNull();
  const sealedA = await page.evaluate((prefix) => {
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (key !== null && key.startsWith(prefix)) {
        return key;
      }
    }
    return null;
  }, `fsrs-cards.sealed.${meA.user_id}.`);
  expect(sealedA).toBeTruthy();

  await register(page, emailB, "Account B");
  const tokenB = await token(page);
  expect(tokenB).not.toBe(tokenA);

  const bDecks = await request.get("/api/v1/decks", {
    headers: headers(tokenB),
  });
  const bDeckText = await bDecks.text();
  expect(bDeckText).not.toContain(deckName);

  const bNotes = await request.get("/api/v1/notes?limit=100", {
    headers: headers(tokenB),
  });
  expect(await bNotes.text()).not.toContain(secretFront);

  const meB = (await (
    await request.get("/api/v1/auth/me", { headers: headers(tokenB) })
  ).json()) as { user_id: string };
  const bScopedKey = await page.evaluate(
    (key) => localStorage.getItem(key),
    `fsrs-cards.profile.${meB.user_id}.fsrs-cards.assistant.api-key.v1`,
  );
  expect(bScopedKey).toBeNull();

  await signOut(page);
  await signIn(page, emailA);
  const tokenA2 = await token(page);
  const aNotes = await request.get("/api/v1/notes?limit=100", {
    headers: headers(tokenA2),
  });
  expect(await aNotes.text()).toContain(secretFront);
  await expect
    .poll(() =>
      page.evaluate((key) => localStorage.getItem(key), aKeyName),
    )
    .toBe("sk-a-secret");
});
