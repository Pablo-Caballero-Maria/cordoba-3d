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
  // The service worker asks for the pictures itself, and that is a connection.
  const sources = (name: string) =>
    headers["content-security-policy"].split(";").find((rule) => rule.trim().startsWith(name)) ?? "";
  for (const host of ["upload.wikimedia.org", "ovc.catastro.meh.es"])
    for (const rule of ["img-src", "connect-src"]) expect(sources(rule)).toContain(host);
  expect(headers["strict-transport-security"]).toContain("max-age");
});

test("the world is served to be kept", async ({ request }) => {
  for (const path of ["/world/tiles/0_0.bin", "/materials/brick.webp", "/people/people.bin"]) {
    const file = await request.get(path);
    expect(file.ok()).toBe(true);
    expect(file.headers()["cache-control"]).toMatch(/max-age=[1-9]\d+/);
  }
});

test("without a database the game works as a guest", async ({ request }) => {
  const account = await request.get("/api/account");
  expect(await account.json()).toEqual({ enabled: false, username: null, progress: null });
});
