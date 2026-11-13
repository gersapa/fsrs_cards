import { expect, test } from "@playwright/test";

const email = `e2e-auth-${Date.now()}@example.com`;
const password = "correct horse battery staple";

test("register, persist the session, sign out, and sign back in", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByTestId("login-screen")).toBeVisible();

  await page.getByTestId("auth-toggle-register").click();
  await page.getByTestId("auth-email").fill(email);
  await page.getByTestId("auth-display-name").fill("E2E Learner");
  await page.getByTestId("auth-password").fill(password);
  await page.getByTestId("auth-submit").click();

  await expect(page.getByTestId("welcome-panel")).toBeVisible();
  await expect(
    page.getByRole("banner").getByText("Hosted library"),
  ).toBeVisible();

  // A protected request proves the stored token is used.
  await page.getByTestId("notes-shortcut").click();
  await expect(page.getByTestId("notes-panel")).toBeVisible();
  await expect(
    page
      .getByTestId("notes-panel")
      .getByRole("button", { name: "New", exact: true }),
  ).toBeVisible();

  await page.reload();
  await expect(page.getByTestId("notes-panel")).toBeVisible();
  await expect(
    page.getByRole("banner").getByText("Hosted library"),
  ).toBeVisible();

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByTestId("login-screen")).toBeVisible();
  await page.reload();
  await expect(page.getByTestId("login-screen")).toBeVisible();

  await page.getByTestId("auth-email").fill(email);
  await page.getByTestId("auth-password").fill("wrong password");
  await page.getByTestId("auth-submit").click();
  await expect(page.getByTestId("auth-error")).toContainText(
    "Email or password is incorrect.",
  );

  await page.getByTestId("auth-password").fill(password);
  await page.getByTestId("auth-submit").click();
  await expect(
    page.getByRole("banner").getByText("Hosted library"),
  ).toBeVisible();
});
