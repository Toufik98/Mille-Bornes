/** Formats de la recette : plateau entier et choix utilisables, en paysage, à 200 % et avec un texte agrandi. */
import { type Browser, expect, type Page, test } from "@playwright/test";
import { TEXTES_PLATEAU } from "../src/textesplateau.ts";

/** Nom du Tourbillon tel que le jeu l'écrit, avec sa coupe possible. */
const LE_PLUS_LONG = { fr: TEXTES_PLATEAU.fr.nomCourt.tourbillon!, en: TEXTES_PLATEAU.en.nomCourt.tourbillon! };

const ouvrir = async (navigateur: Browser, [width, height]: readonly [number, number], depart: "Jouer" | "Partie guidée", langue: "fr" | "en" = "fr"): Promise<Page> => {
  const contexte = await navigateur.newContext({ baseURL: test.info().project.use.baseURL, locale: "fr-FR", viewport: { width, height }, hasTouch: true });
  const page = await contexte.newPage();
  await page.goto(langue === "en" ? "en/" : "./");
  await page.locator("#equipage").selectOption("albatros"); // le nom le plus large, au lieu d'un nom au hasard
  const nom = langue === "fr" ? depart : depart === "Jouer" ? "Play" : "Guided game";
  await page.getByRole("button", { name: nom, exact: true }).click();
  await page.locator(".composeur[data-actif=true]").waitFor();
  return page;
};
/** Cases dont le centre, à l'écran, répond au toucher. */
const touchables = (page: Page) => page.evaluate(() => [...document.querySelectorAll(".prise")].filter((prise) => {
  const r = prise.getBoundingClientRect();
  return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === prise;
}).length);
const largeurDeCase = (page: Page) => page.evaluate(() => document.querySelector(".prise")!.getBoundingClientRect().width);
/** Commandes qui sortent de l'écran par le côté ou qui se recouvrent, et pixels de défilement horizontal. */
const defauts = (page: Page) => page.evaluate((longs) => {
  // Les vents offerts sont tirés au sort : mesurer toujours avec le nom le plus long, sur les trois.
  const noms = [...document.querySelectorAll(".vents span")], lus = noms.map((e) => e.textContent);
  for (const e of noms) e.textContent = longs[document.documentElement.lang as "fr" | "en"];
  const commandes = [...document.querySelectorAll<HTMLElement>(".vue button, .vue .vents label, .lecon button")].filter((e) => e.getClientRects().length);
  const nom = (e: HTMLElement) => e.textContent!.trim() || e.ariaLabel!;
  const boites = commandes.map((e) => e.getBoundingClientRect());
  const dehors = commandes.filter((e, i) => boites[i]!.left < -0.5 || boites[i]!.right > innerWidth + 0.5 || e.scrollWidth > e.clientWidth + 1).map(nom);
  const dessus: string[] = [];
  boites.forEach((a, i) => boites.forEach((b, j) => {
    if (i < j && a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5) dessus.push(`${nom(commandes[i]!)} / ${nom(commandes[j]!)}`);
  }));
  const defilement = document.documentElement.scrollWidth - innerWidth;
  noms.forEach((e, i) => { e.textContent = lus[i]!; });
  return { dehors, dessus, defilement };
}, LE_PLUS_LONG);
const AUCUN = { dehors: [], dessus: [], defilement: 0 };

for (const taille of [[740, 360], [844, 390], [915, 412], [932, 430], [720, 450]] as const) {
  for (const depart of ["Jouer", "Partie guidée"] as const) {
    test(`paysage ${taille.join(" × ")}, ${depart} : plateau entier à gauche, choix à droite`, async ({ browser }) => {
      const page = await ouvrir(browser, taille, depart);
      expect(await touchables(page)).toBe(37);
      expect(await largeurDeCase(page)).toBeGreaterThanOrEqual(44);
      expect(await defauts(page)).toEqual(AUCUN);
      await expect(page.locator("#valider")).toBeInViewport({ ratio: 1 });
      expect(await page.evaluate(() => document.querySelector(".composeur")!.getBoundingClientRect().left - document.querySelector(".plateau")!.getBoundingClientRect().right)).toBeGreaterThanOrEqual(0);
      // Seule la colonne de droite défile : le plateau ne bouge ni en haut, ni en bas de la page.
      for (const ou of ["top", "bottom"] as const) {
        await page.evaluate((vers) => scrollTo(0, vers === "top" ? 0 : document.documentElement.scrollHeight), ou);
        expect(await touchables(page)).toBe(37);
      }
      await page.context().close();
    });
  }
}

for (const taille of [[320, 568], [360, 640], [360, 740]] as const) {
  test(`téléphone ${taille.join(" × ")} : 37 cases sans défiler, plateau immobile pendant le tour, tableau entier en anglais`, async ({ browser }) => {
    const page = await ouvrir(browser, taille, "Jouer", "en");
    expect(await touchables(page)).toBe(37);
    expect(await defauts(page)).toEqual(AUCUN);
    const haut = () => page.evaluate(() => document.querySelector(".plateau2d")!.getBoundingClientRect().top);
    const depart = await haut();
    await page.locator(".prise.possible").first().tap();
    await expect(page.locator("#valider")).toBeEnabled();
    expect(await haut()).toBe(depart);
    if (await page.locator(".lueur").count()) {
      const ou = await page.locator("#destination option").first().textContent();
      const lettre = /island ([A-H])/.exec(ou!)?.[1], ciel = /(-?\d), (-?\d)/.exec(ou!);
      const c = lettre ? await page.locator(`[data-ile="${lettre}"]`).getAttribute("data-ou") : `${ciel![1]},${ciel![2]}`;
      await page.locator(`.prise[data-case="${c}"]`).tap();
      await expect(page.locator(".bilan")).toContainText("Cost");
      expect(await haut()).toBe(depart);
    }
    // L'automate est tiré au sort : mesurer avec le nom le plus large.
    expect(await page.evaluate(() => { const s = document.querySelector(".scores")!; s.querySelectorAll("tbody th")[1]!.querySelector("span")!.textContent = "Cormorant"; return s.scrollWidth - s.clientWidth; })).toBeLessThanOrEqual(0);
    await page.context().close();
  });
}

for (const [police, taille] of [[32, [360, 740]], [24, [360, 740]], [32, [1440, 900]], [32, [768, 1024]]] as const) {
  test(`texte de ${police} px, ${taille.join(" × ")} : tout le plateau une fois atteint, aucune commande coupée`, async ({ playwright }) => {
    const navigateur = await playwright.chromium.launch({ args: [`--blink-settings=defaultFontSize=${police}`] });
    for (const langue of ["fr", "en"] as const) {
      const page = await ouvrir(navigateur, taille, "Jouer", langue);
      expect(await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize))).toBe(police);
      await page.locator(".plateau2d").evaluate((e) => e.scrollIntoView({ block: "start" }));
      expect(await touchables(page)).toBe(37);
      expect(await defauts(page)).toEqual(AUCUN);
      // Un tour entier au doigt, avec ce qu'il faut de défilement.
      await page.locator(".prise.possible").first().tap();
      await expect(page.locator("#valider")).toBeEnabled();
      expect(await defauts(page)).toEqual(AUCUN);
      await page.locator("#valider").tap();
      await expect(page.locator(".journal li").first()).toBeAttached();
      await page.goto(langue === "en" ? "en/" : "./");
      await page.locator(".exemple .plateau2d").waitFor();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
      await page.context().close();
    }
    await navigateur.close();
  });
}

for (const langue of ["fr", "en"] as const) {
  test(`paysage 740 × 360, texte de 32 px (${langue}) : l'un sous l'autre, un tour joué au doigt`, async ({ playwright }) => {
    const navigateur = await playwright.chromium.launch({ args: ["--blink-settings=defaultFontSize=32"] });
    const page = await ouvrir(navigateur, [740, 360], "Jouer", langue);
    expect(await largeurDeCase(page)).toBeGreaterThanOrEqual(24);
    expect(await defauts(page)).toEqual(AUCUN);
    // Le plateau tient dans la hauteur de l'écran : une fois atteint, ses 37 cases répondent au doigt.
    await page.locator(".plateau2d").evaluate((e) => e.scrollIntoView());
    expect(await touchables(page)).toBe(37);
    await page.locator(".prise.possible").first().tap();
    await expect(page.locator("#valider")).toBeEnabled();
    await page.locator("#valider").tap();
    await expect(page.locator(".journal li").first()).toBeAttached();
    await navigateur.close();
  });
}
