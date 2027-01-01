import { expect, type Page, test } from "@playwright/test";

// En CI il n'y a pas de carte graphique : le navigateur dessine lui-même.
test.use({ launchOptions: { args: ["--enable-unsafe-swiftshader"] } });

const toile = (page: Page) => page.locator(".scene canvas");
const monTour = (page: Page) => page.locator(".composeur[data-actif=true]");

test.beforeEach(async ({ page }) => {
  await page.goto("");
  test.skip(await page.locator("script[data-relief]").count() === 0, "page construite sans la vue en relief");
});

/** Touche le plateau de haut en bas jusqu'à une case où la tuile peut être posée. */
async function poser(page: Page) {
  const boite = (await toile(page).boundingBox())!;
  for (let i = 1; i < 12; i++) {
    await page.mouse.click(boite.x + boite.width * (i % 2 ? 0.5 : 0.35), boite.y + (boite.height * i) / 12);
    if (await page.locator("#annuler").isEnabled()) return;
  }
  throw new Error("aucune case acceptée");
}

test("en relief : chargé à la demande, un tour joué sur le plateau, puis retour à plat si la 3D est perdue", async ({ page }) => {
  test.setTimeout(90_000);
  const erreurs: string[] = [], modules: string[] = [];
  page.on("pageerror", (e) => erreurs.push(String(e)));
  // La politique de sécurité de la page parle par la console. Un autre essai tue l'API : une coupure n'est pas une erreur ici.
  page.on("console", (m) => { if (m.type() === "error" && !m.text().startsWith("WebSocket")) erreurs.push(m.text()); });
  page.on("request", (r) => { if (r.url().includes("vue3d")) modules.push(r.url()); });
  await page.getByRole("button", { name: "Jouer", exact: true }).click();
  await monTour(page).waitFor();
  expect(modules).toEqual([]);
  await page.getByRole("button", { name: "Plateau en relief" }).click();
  await expect(toile(page)).toBeVisible();
  expect(modules).toHaveLength(1);

  await poser(page);
  await expect(page.locator("#valider")).toBeEnabled({ timeout: 40_000 });
  const coup = page.locator(".journal ol > li").first(), avant = await coup.count() ? await coup.getAttribute("value") : null;
  await page.locator("#valider").click();
  await expect(async () => expect(await coup.getAttribute("value")).not.toBe(avant)).toPass({ timeout: 40_000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
  expect(erreurs).toEqual([]);

  await toile(page).evaluate((c: HTMLCanvasElement) => c.getContext("webgl2")!.getExtension("WEBGL_lose_context")!.loseContext());
  await expect(toile(page)).toHaveCount(0);
  await expect(page.locator(".plateau2d")).toBeVisible();
  await monTour(page).waitFor();
});
