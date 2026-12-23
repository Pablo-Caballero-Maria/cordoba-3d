import { expect, test } from "@playwright/test";

import { WORLD_CACHE } from "../src/sw/pages";

test("the city opens without a connection", async ({ page, context }) => {
  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  // Under the worker's control, everything that is loaded is kept.
  await page.reload();
  await expect(page.getByRole("button", { name: /Entrar en la ciudad/ })).toBeVisible({ timeout: 120_000 });
  await expect
    .poll(() => page.evaluate(async (name) => (await (await caches.open(name)).keys()).length, WORLD_CACHE))
    .toBeGreaterThan(20);
  await context.setOffline(true);
  await page.reload();
  await page.getByRole("button", { name: /Entrar en la ciudad/ }).click({ timeout: 120_000 });
  await expect(page.getByText("Puente Romano").first()).toBeVisible();
  await page.goto("/fuentes");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("De dónde salen los datos");
});
