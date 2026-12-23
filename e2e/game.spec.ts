import { expect, test, type Page } from "@playwright/test";

/** Goes past the title into the game. */
async function enter(page: Page, hash = ""): Promise<void> {
  await page.goto(`/${hash}`);
  await page.getByRole("button", { name: /Entrar en la ciudad|Continuar/ }).click({ timeout: 120_000 });
  await expect(page.getByRole("button", { name: "Abrir el mapa de la ciudad" })).toBeVisible();
}

test("the city loads and the player walks through it", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    // Other sites (the weather, the pictures) may fail: the game goes on without them.
    if (message.type() === "error" && !/Failed to load resource/.test(message.text()))
      errors.push(message.text());
  });
  await enter(page);
  await expect(page.getByText("Puente Romano").first()).toBeVisible();
  const moved = page.waitForFunction(() =>
    localStorage.getItem("cordoba-progress")?.includes("puente-romano"),
  );
  await page.keyboard.down("KeyW");
  await moved;
  await page.keyboard.up("KeyW");
  expect(errors).toEqual([]);
});

test("the game goes on after the graphics card fails", async ({ page }) => {
  await enter(page);
  await page.evaluate(() => {
    const context = document.querySelector("canvas")?.getContext("webgl2");
    context?.getExtension("WEBGL_lose_context")?.loseContext();
  });
  await expect(page.getByText("La tarjeta gráfica se ha quedado sin memoria")).toBeVisible();
  const isLost = (): Promise<boolean | undefined> =>
    page.evaluate(() => document.querySelector("canvas")?.getContext("webgl2")?.isContextLost());
  await expect.poll(isLost).toBe(false);
});

test("a link opens the view it says", async ({ page }) => {
  await enter(page, "#v=8,-715,0,180,0,a,12");
  await expect(page.getByText(/12:0\d/).first()).toBeVisible();
  await expect(page.getByText(/Tendillas/).first()).toBeVisible();
});

test("a place is found by name and shown", async ({ page }) => {
  await enter(page);
  await page.keyboard.press("KeyB");
  await page.getByRole("searchbox").fill("sinagoga");
  await page.getByRole("listitem").filter({ hasText: "Sinagoga" }).getByRole("button").first().click();
  const panel = page.getByRole("dialog", { name: "Sinagoga" });
  await expect(panel).toContainText("Sin descubrir");
  await panel.getByRole("button", { name: "Llévame" }).click();
  await expect(page.getByText(/\d+ (m|km)/).first()).toBeVisible();
});

test("the theme is remembered without a flash", async ({ page }) => {
  await enter(page);
  await page.keyboard.press("Escape");
  await page
    .getByRole("radio", { name: "Oscuro" })
    .or(page.getByRole("switch", { name: /oscuro/i }))
    .first()
    .click();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});
