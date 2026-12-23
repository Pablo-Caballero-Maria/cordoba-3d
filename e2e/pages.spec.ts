import { expect, test } from "@playwright/test";

test("the sources are credited", async ({ page }) => {
  await page.goto("/fuentes");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("De dónde salen los datos");
  for (const name of ["Catastro", "Instituto Geográfico Nacional", "OpenStreetMap", "AUCORSA"]) {
    await expect(page.getByRole("link", { name })).toBeVisible();
  }
});

test("an address that doesn't exist says so", async ({ page }) => {
  const response = await page.goto("/calle-que-no-existe");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Esta calle no está en el mapa");
});

test("every answer carries the security headers", async ({ request }) => {
  const headers = (await request.get("/")).headers();
  expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["strict-transport-security"]).toContain("max-age");
});

test("the world is served to be kept", async ({ request }) => {
  const tile = await request.get("/world/tiles/0_0.bin");
  expect(tile.ok()).toBe(true);
  expect(tile.headers()["cache-control"]).toMatch(/max-age=\d+/);
});

test("without a database the game works as a guest", async ({ request }) => {
  const account = await request.get("/api/account");
  expect(await account.json()).toEqual({ enabled: false, username: null, progress: null });
});
