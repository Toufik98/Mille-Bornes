import { expect, type Page, test } from "@playwright/test";
import { joueur, ouvrirPlace, trajet, vue } from "./serveur.ts";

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

  // Mêmes repères qu'à plat : une lettre par île, et les coordonnées du ciel quand la liste est ouverte.
  const ecrits = page.locator(".scene span");
  const lettres = async () => (await ecrits.allTextContents()).filter((x) => /^[A-H]$/.test(x)).sort().join("");
  await expect.poll(lettres).toBe("ABCDEFGH");
  const liste = page.getByRole("button", { name: "Choisir dans une liste" });
  await expect(ecrits.filter({ hasText: "," })).toHaveCount(0);
  await liste.click();
  await expect(ecrits.filter({ hasText: "," })).toHaveCount(28);
  await liste.click();
  await expect(ecrits.filter({ hasText: "," })).toHaveCount(0);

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

test("en relief, texte de 32 px, 360 × 740 : boutons séparés, lettres et gains entiers", async ({ playwright }) => {
  test.setTimeout(90_000);
  const navigateur = await playwright.chromium.launch({ args: ["--enable-unsafe-swiftshader", "--blink-settings=defaultFontSize=32"] });
  const page = await (await navigateur.newContext({ baseURL: test.info().project.use.baseURL, locale: "fr-FR", viewport: { width: 360, height: 740 } })).newPage();
  await page.goto("./");
  await page.locator("#equipage").selectOption("cormoran"); // un des noms les plus larges
  await page.getByRole("button", { name: "Jouer", exact: true }).click();
  await monTour(page).waitFor();
  await page.getByRole("button", { name: "Plateau en relief" }).click();
  await expect.poll(async () => (await page.locator(".scene span").allTextContents()).filter((x) => /^[A-H]$/.test(x)).length).toBe(8);
  const [a, b] = [(await page.getByRole("button", { name: /^Vue/ }).boundingBox())!, (await page.getByRole("button", { name: "Plateau à plat" }).boundingBox())!];
  expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true);
  /** Étiquettes qui sortent du plateau par le côté, relevées à chaque image jusqu'à la fin du coup. */
  await page.evaluate(() => {
    const vues = new Set<string>(), dehors = new Set<string>();
    Object.assign(window, { vues, dehors });
    const relever = () => {
      for (const e of document.querySelectorAll(".scene span")) {
        const r = e.getBoundingClientRect();
        vues.add(e.textContent!);
        if (/^[A-H]$|\+/.test(e.textContent!) && (r.left < -0.5 || r.right > innerWidth + 0.5)) dehors.add(e.textContent!);
      }
      requestAnimationFrame(relever);
    };
    requestAnimationFrame(relever);
  });
  await page.locator("#ouvrir-listes").click();
  await page.locator("#case").selectOption({ index: 1 });
  await expect(page.locator("#valider")).toBeEnabled({ timeout: 40_000 });
  await page.locator("#valider").click();
  const lu = (nom: string) => page.evaluate((n) => [...(window as unknown as Record<string, Set<string>>)[n]!], nom);
  await expect.poll(async () => (await lu("vues")).some((x) => x === "Cormoran (vous) : +2 élan"), { timeout: 40_000 }).toBe(true);
  await page.waitForTimeout(300); // le temps de placer le gain
  expect(await lu("dehors")).toEqual([]);
  await navigateur.close();
});

for (const langue of ["fr", "en"] as const) {
  test(`partie guidée en relief, 360 × 640 (${langue}) : après la bascule, le plateau est entier au-dessus des choix`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await page.goto(langue === "en" ? "en/" : "./");
    await page.getByRole("button", { name: langue === "en" ? "Guided game" : "Partie guidée" }).click();
    await monTour(page).waitFor();
    await page.getByRole("button", { name: langue === "en" ? "3D board" : "Plateau en relief" }).click();
    await expect(toile(page)).toBeVisible();
    await expect.poll(() => page.evaluate(() => {
      const [plateau, choix] = [".plateau", ".composeur"].map((c) => document.querySelector(c)!.getBoundingClientRect());
      return plateau!.top >= 0 && plateau!.bottom <= choix!.top + 1 && choix!.bottom <= innerHeight + 1;
    })).toBe(true);
  });
}

test("en relief, mouvement réduit : les gains s'affichent sur place, puis s'effacent", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const s = await ouvrirPlace(page, "fr", vue(1, [joueur("grue"), joueur("sterne")]));
  await page.getByRole("button", { name: "Plateau en relief" }).click();
  await expect(toile(page)).toBeVisible();
  s.etat(1, vue(2, [joueur("grue", 7, { case: [3, 0] }), joueur("sterne")]), "joueur", trajet(0, [[1, 0], [2, 0], [3, 0]], 7));
  const gain = page.locator(".scene span").filter({ hasText: "+7" });
  await expect(gain).toHaveCount(1);
  await expect(gain).toHaveCount(0, { timeout: 10_000 });
});
