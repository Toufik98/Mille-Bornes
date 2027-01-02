/** Fiches, tableau, ligne du haut et pastilles de gain : rien de coupé, rien de recouvert, rien qui fait bouger le plateau. */
import { expect, type Page, test } from "@playwright/test";
import { joueur, ouvrirPlace, vue } from "./serveur.ts";

/** Police plus large que celle du poste, comme sur certains téléphones. */
const elargir = (page: Page) => page.evaluate(() => {
  const feuille = new CSSStyleSheet();
  feuille.replaceSync("* { letter-spacing: .06em !important; }");
  document.adoptedStyleSheets = [feuille];
});
const LARGES = ["cormoran", "hirondelle", "macareux", "albatros"];

for (const langue of ["fr", "en"] as const) for (const [l, h] of [[320, 568], [360, 640], [360, 740], [740, 360], [1440, 900]] as const) for (const large of [false, true]) {
  test(`fiches ${l} × ${h}, ${langue}${large ? ", police large" : ""} : noms entiers, points et élan séparés`, async ({ page }) => {
    await page.setViewportSize({ width: l, height: h });
    await ouvrirPlace(page, langue, vue(1, [joueur("cormoran", 48, { energie: 6 }), joueur("hirondelle", 52, { energie: 6, automate: true })]));
    if (large) await elargir(page);
    const mesurer = () => page.evaluate(() => [...document.querySelectorAll(".fiche")].map((f) => {
      const nom = f.querySelector<HTMLElement>(".nom")!, cadre = nom.parentElement!.getBoundingClientRect(), n = nom.getBoundingClientRect();
      const portee = new Range();
      portee.selectNodeContents(f.querySelector<HTMLElement>(".points b")!);
      const points = portee.getBoundingClientRect(), pts = f.querySelector<HTMLElement>(".points")!;
      portee.selectNodeContents(pts);
      const fin = Math.max(points.right, portee.getBoundingClientRect().right), elan = f.querySelector(".elan")!.getBoundingClientRect(), boite = f.getBoundingClientRect();
      return { nom: !n.width || (nom.scrollWidth <= nom.clientWidth + 1 || getComputedStyle(nom).display === "inline") && n.right <= cadre.right + 0.5 && n.bottom <= cadre.bottom + 3, separes: fin <= elan.left + 0.5, dedans: elan.right <= boite.right + 0.5 };
    }));
    expect(await mesurer()).toEqual(Array(2).fill({ nom: true, separes: true, dedans: true }));
  });
}

test("à quatre, 360 × 640 : le tableau relie chaque forme à son nom, sans déborder", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await ouvrirPlace(page, "fr", vue(1, LARGES.map((e) => joueur(e, 20))), "salon");
  const formes = (ou: string) => page.evaluate((c) => [...document.querySelectorAll(`${c} .icone-equipage path`)].map((e) => `${e.getAttribute("class")} ${e.getAttribute("d")}`), ou);
  expect(await formes(".equipages")).toHaveLength(4);
  expect(await formes(".scores tbody th")).toEqual(await formes(".equipages"));
  await expect(page.locator(".scores tbody th").nth(2)).toContainText("Macareux");
  for (const large of [false, true]) {
    if (large) await elargir(page);
    expect(await page.evaluate(() => { const s = document.querySelector(".scores")!; return s.scrollWidth - s.clientWidth; })).toBeLessThanOrEqual(0);
  }
});

for (const langue of ["fr", "en"] as const) for (const large of [false, true]) {
  test(`salon, 360 × 640, ${langue}${large ? ", police large" : ""} : le plateau ne bouge pas d'un tour à l'autre`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    const tous = LARGES.map((e) => joueur(e, 20)), s = await ouvrirPlace(page, langue, vue(1, tous), "salon");
    if (large) await elargir(page);
    const hauts = new Set<number>();
    for (let seq = 1; seq <= 12; seq++) {
      s.etat(seq, vue(seq + 1, tous), "joueur", [], { echeance: 59_000 });
      await expect(page.locator(".tour")).toContainText(new RegExp(` ${seq + 1} `));
      await expect(page.locator(".temps")).not.toBeEmpty();
      hauts.add(await page.evaluate(() => Math.round(document.querySelector(".plateau")!.getBoundingClientRect().top + scrollY)));
    }
    expect([...hauts]).toHaveLength(1);
  });
}

test("gains : chaque pastille contient son texte, et deux îles voisines n'en superposent pas", async ({ page }) => {
  await page.goto("./");
  for (const large of [false, true]) for (const langue of ["fr", "en"]) {
    if (large) await elargir(page);
    const vu = await page.evaluate(async (l) => {
      const { creerPlateau2d } = await import(new URL("app/vue2d/index.js", document.baseURI).href);
      const cadre = document.createElement("div");
      document.querySelector("main")!.replaceChildren(cadre);
      const plateau = creerPlateau2d(cadre, l, { toucher() {}, abandonner() {} });
      const iles = [[-1, 3], [-2, 2], [1, -3], [2, -2], [3, 0]], joueurs = [0, 1, 2, 3].map(() => ({ case: [3, 0], balises: iles, liaisons: [] }));
      plateau.montrer({ seq: 1, siege: null, vue: { iles, tuiles: [], poses: [], offre: [], actif: 0, joueurs } }, null, { viser: null, coordonnees: false });
      plateau.animer([...iles.flatMap((ile) => [0, 1].map((siege) => ({ type: "balise", siege, case: ile, points: 3 }))), { type: "conserve", siege: 0, gain: 2, energie: 2 }]);
      for (const a of cadre.getAnimations({ subtree: true })) { a.pause(); a.currentTime = 1200; }
      const gains = [...cadre.querySelectorAll(".gain")].map((g) => ({ fond: g.querySelector("rect")!.getBoundingClientRect(), texte: g.querySelector("text")!.getBoundingClientRect() }));
      return { nombre: gains.length, contenus: gains.every(({ fond, texte }) => texte.left >= fond.left && texte.right <= fond.right),
        separes: gains.every(({ fond: a }, i) => gains.every(({ fond: b }, j) => i === j || a.bottom <= b.top + 0.5 || b.bottom <= a.top + 0.5 || a.right <= b.left + 0.5 || b.right <= a.left + 0.5)) };
    }, langue);
    expect(vu).toEqual({ nombre: 11, contenus: true, separes: true });
  }
});
