import { expect, test } from "../e2e/fixtures/test";

import { seedDeck } from "./support";

test("worker A reads its own library through the browser", async ({
  api,
  page,
  workerApi,
}, testInfo) => {
  const name = `Spike A ${testInfo.workerIndex} ${Date.now()}`;
  await seedDeck(api, name);
  expect(workerApi.libraryPath).toContain(`fsrs-e2e-${testInfo.workerIndex}-`);

  await page.goto("/");
  await page
    .getByTestId("activity-bar")
    .getByRole("button", { name: "Decks", exact: true })
    .click();
  const sidebar = page.getByTestId("contextual-sidebar");
  await expect(sidebar).toBeVisible();
  await expect(
    sidebar.getByRole("button", { name, exact: true }),
  ).toBeVisible();

  console.log(
    `[spike-a] worker=${testInfo.workerIndex} api=${workerApi.baseURL} library=${workerApi.libraryPath}`,
  );
});
