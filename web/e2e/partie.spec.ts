import { execSync } from "node:child_process";
import { type Browser, expect, type Locator, type Page, test } from "@playwright/test";
import { SLUG } from "../src/textes.ts";

const dire = (page: Page) => page.locator(".tour");
/** Numéro du dernier coup montré, 0 avant le premier. */
const seq = (page: Page) => page.evaluate(() => document.querySelector<HTMLLIElement>("ol > li")?.value ?? 0);
/** Pixels qui dépassent, dans la page ou dans le tableau des scores. */
const debordement = (page: Page) => page.evaluate(() => Math.max(...[document.documentElement, ...document.querySelectorAll(".scores")].map((e) => e.scrollWidth - e.clientWidth)));

/** Avance avec Tab jusqu'à ce contrôle, comme une personne sans souris. */
async function atteindre(page: Page, cible: string) {
  for (let i = 0; i < 120; i++) {
    if (await page.evaluate((c) => document.activeElement?.matches(c) ?? false, cible)) return;
    await page.keyboard.press("Tab");
  }
  throw new Error(`${cible} : jamais atteint au clavier`);
}

/** C'est au tour de cette page, et le plateau montre le dernier état. */
const monTour = (page: Page) => page.locator(".composeur[data-actif=true]");
const valider = (page: Page) => page.locator("#valider");

/** Un tour au clavier, par les listes : la première case, puis la première destination s'il y en a une. */
async function jouerAuClavier(page: Page) {
  await monTour(page).waitFor();
  await atteindre(page, ".composeur input[type=radio]:checked");
  if (!(await page.locator("#case").isVisible())) {
    await atteindre(page, "#ouvrir-listes");
    await page.keyboard.press("Enter");
  }
  await atteindre(page, "#case");
  await page.keyboard.press("ArrowDown");
  await expect(valider(page)).toBeEnabled();
  if (await page.locator("#y-aller").isEnabled()) {
    await atteindre(page, "#y-aller");
    await page.keyboard.press("Enter");
    await expect(page.locator(".consigne")).toBeFocused();
    await expect(valider(page)).toBeEnabled();
  }
  await atteindre(page, "#valider");
  await page.keyboard.press("Enter");
}

/** Case d'une île, d'après la lettre écrite dessus. */
const ouEst = async (page: Page, texte: string) => (await page.locator(`[data-ile="${/(?:île|island) ([A-H])/.exec(texte)![1]}"]`).getAttribute("data-ou"))!;

/** Un tour sur le plateau : une case de ciel, puis une île si l'élan le permet. `agir` clique ou touche. */
async function jouerSurLePlateau(page: Page, agir: (cible: Locator) => Promise<void>) {
  await monTour(page).waitFor();
  await agir(page.locator(".prise.possible").first());
  await expect(valider(page)).toBeEnabled();
  const ile = (await page.locator("#destination option").allTextContents()).find((x) => x.startsWith("île"));
  if (ile) {
    await agir(page.locator(`.prise[data-case="${await ouEst(page, ile)}"]`));
    await expect(page.locator(".bilan")).toContainText("Coût");
  }
  await agir(valider(page));
}

/** Un tour de la partie guidée, comme l'explication le demande : poser, tourner le vent, aller, valider. */
async function jouerLeTourGuide(page: Page, pose: string, tours: number, ile: string) {
  await page.locator(`.prise[data-case="${pose}"]`).click();
  for (let i = 0; i < tours; i++) await page.getByRole("button", { name: "Tourner le vent vers la droite" }).click();
  await expect(valider(page)).toBeEnabled();
  await page.locator(`.prise[data-case="${ile}"]`).click();
  await expect(page.locator(".bilan")).toContainText("Coût");
  await valider(page).click();
}

/** Le tour le plus court : poser et rester. */
async function jouerALaSouris(page: Page) {
  await monTour(page).waitFor();
  await page.locator(".prise.possible").first().click();
  await valider(page).click();
}

/** Joue seul jusqu'à l'écran de fin. */
async function jusquALaFin(page: Page, jouer: () => Promise<void>) {
  for (;;) {
    await page.locator(".composeur[data-actif=true], .resultat").first().waitFor();
    if (await page.locator(".resultat").isVisible()) return;
    const avant = await seq(page);
    await jouer();
    await expect.poll(() => seq(page)).toBeGreaterThan(avant);
  }
}

const nouvelle = (navigateur: Browser, locale = "fr-FR") =>
  navigateur.newContext({ baseURL: test.info().project.use.baseURL, locale, viewport: { width: 360, height: 740 } }).then((c) => c.newPage());

// @panne : il tue l'API. test.sh le joue à part, car une partie lancée au même moment par un autre essai échouerait.
test("deux navigateurs : partie entière, serveur tué au milieu, page rechargée, fin et relecture", { tag: "@panne" }, async ({ page: a, playwright }) => {
  test.setTimeout(240_000);
  const autre = await playwright.chromium.launch();
  const b = await nouvelle(autre, "en-GB");
  await a.goto("./");
  // Sans choix, le serveur tire au hasard, parfois l'équipage que l'autre personne prend plus bas.
  await a.getByLabel("Votre équipage").selectOption("sterne");
  await a.getByRole("button", { name: "Créer un salon" }).click();
  await expect(a.getByRole("heading", { level: 1 })).toHaveText(/^Salon [A-Z0-9]{6}$/);
  await expect(a.getByRole("button", { name: "Lancer la partie" })).toBeDisabled();
  const lien = await a.getByLabel("Lien d'invitation").inputValue();

  await b.goto(lien);
  await b.getByRole("link", { name: "English" }).click(); // garde le salon
  await b.getByLabel("Your crew").selectOption("heron");
  await b.getByRole("button", { name: "Join" }).click();
  await expect(b.getByText("The person who created the room will start the game.")).toBeVisible();
  await expect(a.locator("#places li")).toHaveCount(2);
  await a.getByRole("button", { name: "Lancer la partie" }).click();

  const pages = [a, b];
  for (const p of pages) await expect(dire(p)).toHaveText(/(Tour|Turn) 1 /);
  let joues = 0;
  while (!(await a.getByRole("heading", { name: "Partie finie" }).isVisible())) {
    const actif = await Promise.any(pages.map(async (p) => { await monTour(p).waitFor({ timeout: 15_000 }); return p; }));
    if (joues === 8) {
      execSync(process.env.REDEMARRER ?? "false", { stdio: "pipe" });
      for (const p of pages) await expect(p.locator(".liaison p")).toBeEmpty({ timeout: 40_000 });
    }
    if (joues === 11) await b.reload();
    if (joues === 11) await expect(dire(b)).toHaveText(/Turn 12 /);
    const joueur = joues === 8 || joues === 11 ? await Promise.any(pages.map(async (p) => { await monTour(p).waitFor({ timeout: 15_000 }); return p; })) : actif;
    await (joueur === a ? jouerAuClavier(joueur) : jouerALaSouris(joueur));
    joues++;
    for (const p of pages) await expect.poll(() => seq(p), { timeout: 15_000 }).toBe(joues);
  }
  await expect(b.getByRole("heading", { name: "Game over" })).toBeVisible();
  // Une page est en français, l'autre en anglais : mêmes cases, dites dans chaque langue.
  const cases = async (p: Page) => (await p.locator(".scores tbody td").allTextContents()).map((x) => x.replace("Port", "Harbour").replace("île", "island"));
  const finales = await cases(a);
  expect(finales).toEqual(await cases(b));

  await a.getByRole("link", { name: "Revoir la partie" }).click();
  await expect(a.locator("main > p").filter({ hasText: "Avant le premier coup" })).toBeVisible();
  await a.getByRole("button", { name: "Coup suivant" }).click();
  await expect(a.locator("main > p").filter({ hasText: /^Coup 1 sur / })).toBeVisible();
  await a.getByRole("button", { name: "Fin" }).click();
  expect(await cases(a)).toEqual(finales);
  expect(await debordement(a)).toBeLessThanOrEqual(0);
  // Le lien suffit à une personne qui n'a pas joué.
  const c = await nouvelle(autre);
  await c.goto(a.url());
  await expect(c.locator("main > p").filter({ hasText: "Avant le premier coup" })).toBeVisible();
  await autre.close();
});

test("seul, au clavier uniquement, du premier écran à la fin", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto("./");
  await atteindre(page, "#niveau");
  await page.keyboard.press("ArrowUp");
  await atteindre(page, "section button.principal");
  await page.keyboard.press("Enter");
  await expect(dire(page)).toBeVisible();
  await expect(page.locator(".temps")).toBeEmpty();
  expect(await debordement(page)).toBeLessThanOrEqual(0);
  await jusquALaFin(page, () => jouerAuClavier(page));
  expect(await debordement(page)).toBeLessThanOrEqual(0);
  await atteindre(page, "a.bouton");
  await page.keyboard.press("Enter");
  await expect(page.locator("main > p").filter({ hasText: "Avant le premier coup" })).toBeVisible();
});

test("coupure juste après l'envoi d'un coup : il repart et ne compte qu'une fois", async ({ page }) => {
  const coups: string[] = [];
  await page.routeWebSocket(/\/ws$/, (ws) => {
    const serveur = ws.connectToServer();
    ws.onMessage((m) => {
      serveur.send(m);
      if (JSON.parse(m as string).type === "coup") {
        coups.push(m as string);
        if (coups.length === 1) void ws.close({ code: 1012 }); // la réponse n'arrivera pas
      }
    });
    serveur.onMessage((m) => ws.send(m));
  });
  await page.goto("./");
  await page.getByRole("button", { name: "Jouer", exact: true }).click();
  await jouerALaSouris(page);
  await expect.poll(() => coups.length).toBe(2);
  expect(coups[1]).toBe(coups[0]);
  const { seq: envoye } = JSON.parse(coups[0]!);
  await expect(dire(page)).toContainText(`Tour ${envoye + 3} `); // mon coup, puis celui de l'automate
  await expect(page.locator(".alerte[role=alert]")).toBeEmpty();
  await jouerALaSouris(page);
  await expect(dire(page)).toContainText(`Tour ${envoye + 5} `);
});

test("même place dans une deuxième page, puis retour dans la première", async ({ page, context }) => {
  await page.goto("./");
  await page.getByRole("button", { name: "Jouer", exact: true }).click();
  await expect(monTour(page)).toBeVisible();
  const seconde = await context.newPage();
  await seconde.goto(page.url());
  await expect(monTour(seconde)).toBeVisible();
  await expect(page.getByText("Votre place est ouverte dans une autre page.")).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(seconde.locator(".liaison p")).toBeEmpty(); // les deux pages ne se disputent pas la place
  await page.getByRole("button", { name: "Jouer dans cette page" }).click();
  await expect(seconde.getByText("Votre place est ouverte dans une autre page.")).toBeVisible();
  await jouerALaSouris(page);
});

test("partie guidée : l'explication suit les tours et se passe", async ({ page }) => {
  await page.goto("./");
  await page.getByRole("button", { name: "Partie guidée" }).click();
  await expect(page.locator(".lecon")).toContainText("Posez le Courant sur la case marquée, vers l'est. Allez ensuite à l'île E");
  await page.getByRole("button", { name: "Choisir dans une liste" }).click();
  await page.locator("#case").selectOption({ label: "(1, 0)" });
  await page.getByLabel("Destination").selectOption({ label: "île E, coût 2" });
  await page.getByRole("button", { name: "Y aller" }).click();
  await expect(page.locator(".bilan")).toHaveText("Coût 2, élan restant 1. Points : 7 (+7).");
  await page.getByRole("button", { name: "Poser et partir" }).click();
  await expect(page.locator(".lecon")).toContainText("vers le sud-ouest, puis allez à l'île G");
  await page.getByRole("button", { name: "Passer l'explication" }).click();
  await expect(page.locator(".lecon")).toBeHidden();
  await jouerALaSouris(page);
  await expect(monTour(page)).toBeVisible();
  await expect(page.locator(".lecon")).toBeHidden();
});

for (const [nom, options, agir] of [
  ["à la souris, 1440 px", { viewport: { width: 1440, height: 900 } }, (c: Locator) => c.click()],
  ["au toucher, 360 px", { viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true }, (c: Locator) => c.tap()],
] as const) {
  test(`seul, sur le plateau, ${nom}, jusqu'à la fin`, async ({ browser }) => {
    test.setTimeout(180_000);
    const contexte = await browser.newContext({ baseURL: test.info().project.use.baseURL, locale: "fr-FR", ...options });
    const page = await contexte.newPage();
    const erreurs: string[] = [];
    page.on("pageerror", (e) => erreurs.push(String(e)));
    page.on("console", (m) => { if (m.type() === "error") erreurs.push(m.text()); });
    await page.goto("./");
    await agir(page.getByRole("button", { name: "Jouer", exact: true }));
    await monTour(page).waitFor();
    // Plateau et choix tiennent ensemble dans l'écran, et les cases font 44 px au moins.
    const visibles = () => page.evaluate(() => {
      const [plateau, choix, prise] = [".plateau2d", ".composeur", ".prise"].map((c) => document.querySelector(c)!.getBoundingClientRect());
      return { haut: plateau!.top, recouvert: innerWidth < 960 ? plateau!.bottom - choix!.top : 0, bas: Math.max(plateau!.bottom, choix!.bottom) - innerHeight, prise: prise!.width };
    });
    await jusquALaFin(page, async () => {
      const v = await visibles();
      expect(v.haut).toBeGreaterThanOrEqual(0);
      expect(v.recouvert).toBeLessThanOrEqual(1);
      expect(v.bas).toBeLessThanOrEqual(1);
      expect(v.prise).toBeGreaterThanOrEqual(44);
      await jouerSurLePlateau(page, agir);
    });
    expect(await page.locator(".equipages [aria-current]").count()).toBeLessThanOrEqual(1);
    expect(await debordement(page)).toBeLessThanOrEqual(0);
    // Rejouer : une autre partie, avec le même équipage, sans repasser par l'accueil.
    const miens = async () => (await page.locator(".equipages .lecteur").allTextContents()).map((x) => x.split(",")[0]!).filter((x) => x.includes("(vous)"));
    const moi = await miens();
    expect(moi).toHaveLength(1);
    const fini = page.url();
    await agir(page.getByRole("button", { name: "Rejouer" }));
    await expect(dire(page)).toContainText("sur 16");
    expect(page.url()).not.toBe(fini);
    expect(await miens()).toEqual(moi);
    expect(erreurs).toEqual([]);
    await contexte.close();
  });
}

test("après la partie guidée, le bouton propose une vraie partie", async ({ page }) => {
  await page.goto("./");
  await page.getByRole("button", { name: "Partie guidée" }).click();
  await jusquALaFin(page, () => jouerALaSouris(page));
  const fini = page.url();
  await page.getByRole("button", { name: "Jouer une vraie partie" }).click();
  await monTour(page).waitFor();
  expect(page.url()).not.toBe(fini);
  await expect(page.locator(".lecon")).toBeHidden();
});

test("tout s'annule avant de valider, et rien ne part avant", async ({ page }) => {
  const coups: unknown[] = [];
  page.on("websocket", (ws) => ws.on("framesent", (f) => { if (JSON.parse(String(f.payload)).type === "coup") coups.push(f.payload); }));
  await page.goto("./");
  await page.getByRole("button", { name: "Partie guidée" }).click();
  await monTour(page).waitFor();
  const posee = page.locator(".posee .signe").first();
  await expect(page.locator("#annuler")).toBeDisabled();
  await page.locator('[data-case="0,0"]').click({ force: true }); // le Port : refusé, sans rien changer
  await expect(page.locator(".consigne")).toHaveText("Le Port ne reçoit pas de vent. Touchez une case éclairée.");
  await page.locator('[data-case="1,0"]').click();
  await expect(page.locator(".posee .dalle > g")).toHaveAttribute("transform", "rotate(0)");
  await page.getByRole("button", { name: "Tourner le vent vers la droite" }).click();
  await expect(page.locator(".posee .dalle > g")).toHaveAttribute("transform", "rotate(60)");
  await page.getByRole("button", { name: "Tourner le vent vers la gauche" }).click();
  await page.locator('[data-case="1,0"]').click();
  await expect(page.locator(".bilan")).toContainText("Coût 1,");
  await page.locator('[data-case="3,0"]').click();
  await expect(page.locator(".bilan")).toHaveText("Coût 2, élan restant 1. Points : 7 (+7).");
  await expect(page.locator(".trajet .arrivee")).toBeVisible();
  // Face au vent, ce trajet n'est plus permis : la tuile reste, le trajet se retire.
  for (let i = 0; i < 3; i++) await page.getByRole("button", { name: "Tourner le vent vers la droite" }).click();
  await expect(page.locator(".trajet .arrivee")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Poser et rester/ })).toBeEnabled();
  await page.locator("#annuler").click();
  await expect(posee).toHaveCount(0);
  await expect(page.locator("#annuler")).toBeDisabled();
  await expect(valider(page)).toBeDisabled();
  expect(coups).toEqual([]);
});

test("mouvement réduit : arrivée directe ; sinon, plus rien ne bouge une fois le coup montré", async ({ page }) => {
  const animations = () => page.evaluate(() => document.getAnimations().length);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("./");
  await page.getByRole("button", { name: "Partie guidée" }).click();
  await monTour(page).waitFor();
  await page.evaluate(() => { const o = Element.prototype.animate; Element.prototype.animate = function (...a) { document.title = "animé"; return o.apply(this, a); }; });
  await jouerSurLePlateau(page, (c) => c.click());
  await expect(dire(page)).toContainText("Tour 3 ");
  await monTour(page).waitFor();
  expect(await page.title()).not.toBe("animé");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await jouerSurLePlateau(page, (c) => c.click());
  await expect.poll(animations).toBeGreaterThan(0);
  await expect(dire(page)).toContainText("Tour 5 ");
  await expect.poll(animations, { timeout: 10_000 }).toBe(0);
  await expect(page.locator(".effets > *")).toHaveCount(0);
});

test("coup adverse, puis aperçu reçu : l'animation va jusqu'au bout, le coup suivant se prépare par-dessus", async ({ page }) => {
  await page.goto("./");
  await page.getByRole("button", { name: "Partie guidée" }).click();
  await jouerSurLePlateau(page, (c) => c.click());
  await page.waitForFunction(() => document.querySelector(".pions [data-siege='1']")!.getAnimations().length > 0); // le coup adverse est à l'écran
  // Ce que deviennent les animations du coup adverse : finies, ou coupées.
  const sort = page.evaluate(async () => {
    const fins = await Promise.allSettled(document.getAnimations().filter((a) => !(a instanceof CSSAnimation)).map((a) => a.finished));
    return fins.map((f) => f.status);
  });
  await expect(dire(page)).toContainText("Tour 3 ");
  await page.locator('[data-case="2,1"]').click();
  await expect(valider(page)).toBeEnabled(); // l'aperçu est arrivé
  await expect(page.locator(".posee")).toBeVisible();
  expect(await page.evaluate(() => document.getAnimations().length)).toBeGreaterThan(0);
  const resultat = await sort;
  expect(resultat.length).toBeGreaterThan(2);
  expect(new Set(resultat)).toEqual(new Set(["fulfilled"]));
  await expect(page.locator(".posee")).toBeVisible();
});

test("balise : rien avant l'arrivée du pion, et celle qui était déjà là reste visible", async ({ page }) => {
  await page.goto("./");
  await page.getByRole("button", { name: "Partie guidée" }).click();
  for (const [pose, tours, ile, tour] of [["1,0", 0, "3,0", 3], ["2,1", 2, "1,2", 5]] as const) {
    await monTour(page).waitFor();
    await jouerLeTourGuide(page, pose, tours, ile);
    // Au deuxième tour, on arrête le coup adverse pendant qu'il se joue.
    if (tour === 3) await expect(dire(page)).toContainText(`Tour ${tour} `);
  }
  // L'automate de la partie guidée joue toujours pareil : il rejoint (3, 0), où le joueur a déjà sa balise.
  await page.locator('[data-balise="1:3,0"]').waitFor({ state: "attached" });
  // Le coup adverse, arrêté juste avant l'arrivée puis montré fini : ce qu'on voit de chaque balise de l'île rejointe.
  const vues = await page.evaluate(() => {
    const animations = document.getAnimations();
    const pion = animations.find((a) => (a.effect as KeyframeEffect).target?.matches(".pions [data-siege='1']"))!;
    const arrivee = Number(pion.effect!.getComputedTiming().endTime);
    const opacite = (siege: number) => {
      const disque = document.querySelector(`[data-balise="${siege}:3,0"]`)!;
      return Number(getComputedStyle(disque).opacity) * Number(getComputedStyle(disque.querySelector(".balise")!).opacity);
    };
    const disque = () => Number(getComputedStyle(document.querySelector('[data-balise="1:3,0"]')!).opacity);
    return [arrivee - 10, arrivee + 2000].map((temps) => {
      for (const a of animations) { a.pause(); a.currentTime = temps; }
      return { disque: disque(), nouvelle: opacite(1), ancienne: opacite(0) };
    });
  });
  expect(vues).toEqual([{ disque: 0, nouvelle: 0, ancienne: 1 }, { disque: 1, nouvelle: 1, ancienne: 1 }]);
});

test("île traversée sans s'arrêter : sa balise attend le passage du pion", async ({ page }) => {
  await page.goto("./");
  const ecart = await page.evaluate(async () => {
    const { creerPlateau2d } = await import(new URL("app/vue2d/index.js", document.baseURI).href);
    const cadre = document.createElement("div");
    document.querySelector("main")!.replaceChildren(cadre);
    const plateau = creerPlateau2d(cadre, "fr", { toucher() {}, abandonner() {} });
    const joueurs = [{ case: [3, 0], balises: [[1, 0], [3, 0]], liaisons: [] }];
    plateau.montrer({ seq: 1, siege: null, vue: { iles: [[1, 0], [3, 0]], tuiles: [], poses: [], offre: [], actif: 0, joueurs } }, null, { viser: null, coordonnees: false });
    const pas = [0, 1, 2].map((q) => ({ type: "pas", siege: 0, de: [q, 0], vers: [q + 1, 0], cout: 0, energie: 0 }));
    plateau.animer([pas[0], { type: "balise", siege: 0, case: [1, 0], points: 3 }, pas[1], pas[2]]);
    const animations = cadre.getAnimations({ subtree: true });
    const x = () => new DOMMatrix(getComputedStyle(cadre.querySelector("[data-siege='0']")!).transform).e;
    const aller = (temps: number) => { for (const a of animations) { a.pause(); a.currentTime = temps; } };
    aller(5000);
    const uneCase = x() / 3;
    for (let temps = 0; temps <= 5000; temps += 5) {
      aller(temps);
      if (Number(getComputedStyle(cadre.querySelector("[data-balise='0:1,0']")!).opacity) > 0) return Math.abs(x() / uneCase - 1);
    }
    return Infinity;
  });
  expect(ecart).toBeLessThan(0.1); // en cases
});

for (const [depart, hauteur] of [["Jouer", 740], ["Jouer", 640], ["Partie guidée", 740], ["Partie guidée", 640]] as const) {
  test(`bouton du relief, 360 × ${hauteur}, ${depart} : il ne couvre aucune case`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: hauteur });
    // Le bouton n'existe qu'avec la vue en relief : on l'annonce, sans la charger.
    await page.addInitScript(() => new MutationObserver(() => {
      document.querySelector<HTMLScriptElement>('script[src="app/main.js"]')?.setAttribute("data-relief", "./vue3d/index.js");
    }).observe(document, { childList: true, subtree: true }));
    await page.goto("./");
    await page.getByRole("button", { name: depart, exact: true }).click();
    await monTour(page).waitFor();
    await expect(page.getByRole("button", { name: "Plateau en relief" })).toBeVisible();
    const couvertes = await page.evaluate(() => [...document.querySelectorAll(".prise")].filter((prise) => {
      const r = prise.getBoundingClientRect();
      return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) !== prise;
    }).map((prise) => prise.getAttribute("data-case")));
    expect(couvertes).toEqual([]);
    expect(await page.evaluate(() => document.querySelector(".plateau2d")!.getBoundingClientRect().bottom - document.querySelector(".composeur")!.getBoundingClientRect().top)).toBeLessThanOrEqual(1);
  });
}

// Une police de téléphone peut être plus large que celle du poste : `ecart` élargit chaque lettre.
for (const langue of ["fr", "en"] as const) for (const ecart of [0, 0.06]) {
  test(`partie guidée, 360 × 640, ${langue}${ecart ? ", police large" : ""} : l'explication, le plateau et les choix tiennent ensemble, sans bouger`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await page.goto(langue === "en" ? "en/" : "./");
    await page.evaluate((e) => {
      const feuille = new CSSStyleSheet();
      feuille.replaceSync(`* { letter-spacing: ${e}em !important; }`);
      document.adoptedStyleSheets = [feuille];
    }, ecart);
    await page.locator("#equipage").selectOption("hirondelle");
    await page.getByRole("button", { name: langue === "en" ? "Guided game" : "Partie guidée" }).click();
    await monTour(page).waitFor();
    // Hauteurs du plateau et positions dans la page, relevées à chaque image pendant que la personne joue.
    await page.evaluate(() => {
      const releves = new Set<string>();
      Object.assign(window, { releves });
      const relever = () => {
        if (document.querySelector(".composeur[data-actif=true]")) releves.add(`plateau ${Math.round(document.querySelector(".plateau")!.getBoundingClientRect().height)}, page ${Math.round(scrollY)}`);
        requestAnimationFrame(relever);
      };
      relever();
    });
    // Les quatre explications : deux leçons, la balise partagée, puis les autres vents.
    for (const [pose, tours, ile] of [["1,0", 0, "3,0"], ["2,1", 2, "1,2"], [null, 0, ""], [null, 0, ""]] as const) {
      await monTour(page).waitFor();
      await expect(page.locator(".lecon")).toBeVisible();
      const v = await page.evaluate(() => {
        const [lecon, plateau, choix, prise] = [".lecon", ".plateau2d", ".composeur", ".prise"].map((c) => document.querySelector(c)!.getBoundingClientRect());
        return { haut: lecon!.top, sousLecon: plateau!.top - lecon!.bottom, cache: plateau!.bottom - choix!.top, bas: choix!.bottom - innerHeight, prise: prise!.width };
      });
      expect(v.haut).toBeGreaterThanOrEqual(0);
      expect(v.sousLecon).toBeGreaterThanOrEqual(0);
      expect(v.cache).toBeLessThanOrEqual(1);
      expect(v.bas).toBeLessThanOrEqual(1);
      expect(v.prise).toBeGreaterThanOrEqual(44);
      await page.locator(pose ? `.prise[data-case="${pose}"]` : ".prise.possible").first().click();
      for (let i = 0; i < tours; i++) await page.locator(".tourner").nth(1).click();
      await expect(valider(page)).toBeEnabled();
      if (ile) {
        await page.locator(`.prise[data-case="${ile}"]`).click();
        await expect(page.locator(".bilan")).toContainText(/Coût|Cost/);
      }
      await valider(page).click();
      await expect(monTour(page)).toHaveCount(0);
    }
    expect(await page.evaluate(() => [...(window as unknown as { releves: Set<string> }).releves])).toHaveLength(1);
  });
}

test("partie guidée : la case à viser suit les gestes, et rester trois fois ne fait rien dire de faux", async ({ page }) => {
  await page.goto("./");
  await page.getByRole("button", { name: "Partie guidée" }).click();
  await monTour(page).waitFor();
  const cible = page.locator("[data-cible]"), lecon = page.locator(".lecon p");
  await expect(cible).toHaveAttribute("data-cible", "1,0");
  await page.locator('.prise[data-case="1,0"]').click();
  await expect(cible).toHaveAttribute("data-cible", "3,0");
  // Le vent tourné ailleurs : c'est le bouton pour le remettre qu'il faut toucher, plus l'île.
  const droite = page.getByRole("button", { name: "Tourner le vent vers la droite" }), gauche = page.getByRole("button", { name: "Tourner le vent vers la gauche" });
  await droite.click();
  await expect(cible).toHaveCount(0);
  await expect(gauche).toHaveClass(/a-toucher/);
  await gauche.click();
  await expect(gauche).not.toHaveClass(/a-toucher/);
  await page.locator('.prise[data-case="3,0"]').click();
  await expect(cible).toHaveCount(0);
  await page.locator("#annuler").click();
  await expect(cible).toHaveAttribute("data-cible", "3,0");
  await page.locator("#annuler").click();
  // Poser loin et rester, trois fois : ni îles reliées, ni élan épuisé, ni gain qui n'existe pas.
  for (const tour of [3, 5, 7]) {
    await page.locator(".prise.possible").first().click();
    await valider(page).click();
    await expect(dire(page)).toContainText(`Tour ${tour} `);
    await monTour(page).waitFor();
    await expect(lecon).not.toContainText(/plus d'élan|vous gagnez|votre groupe/);
  }
  await page.getByRole("button", { name: "Passer l'explication" }).click();
  await expect(cible).toHaveCount(0);
  await page.reload();
  await monTour(page).waitFor();
  await expect(page.locator(".lecon")).toBeHidden(); // passée une fois, passée pour toute la partie
});

test("îles par leur lettre, coordonnées seulement quand la liste est ouverte", async ({ page }) => {
  await page.goto("./");
  await page.getByRole("button", { name: "Partie guidée" }).click();
  await jouerLeTourGuide(page, "1,0", 0, "3,0");
  await expect(dire(page)).toContainText("Tour 3 ");
  // Chaque lettre est écrite sur sa case : de haut en bas, puis de gauche à droite.
  const lettres = await page.evaluate(() => [...document.querySelectorAll(".plateau2d .lettre")].map((e) => {
    const r = e.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
    return `${e.textContent} ${document.elementsFromPoint(x, y).find((d) => d.matches(".prise"))?.getAttribute("data-case")}`;
  }));
  expect(lettres.sort()).toEqual(["A 1,-3", "B -1,-2", "C 2,-2", "D -3,0", "E 3,0", "F -2,2", "G 1,2", "H -1,3"]);
  await expect(page.locator(".journal li").last()).toHaveText(/^\S+ \(vous\)\s: \+3 sur l'île E, relie le Port et l'île E\. Vent posé\s: Courant vers l'est, à l'est du Port\.$/);
  await expect(page.locator(".scores tbody tr").first().locator("td").last()).toHaveText("île E");
  const ciel = page.locator(".coordonnees").first();
  await monTour(page).waitFor();
  await expect(ciel).toBeHidden();
  await page.getByRole("button", { name: "Choisir dans une liste" }).click();
  await expect(ciel).toBeVisible();
  await page.getByRole("button", { name: "Choisir dans une liste" }).click();
  await expect(ciel).toBeHidden();
});

test("gains sur une même île : l'un sous l'autre, entiers, et l'élan d'une autre forme", async ({ page }) => {
  await page.goto("./");
  const vu = await page.evaluate(async () => {
    const { creerPlateau2d } = await import(new URL("app/vue2d/index.js", document.baseURI).href);
    const cadre = document.createElement("div");
    document.querySelector("main")!.replaceChildren(cadre);
    const plateau = creerPlateau2d(cadre, "fr", { toucher() {}, abandonner() {} });
    const resultats = [];
    let seq = 0;
    for (const ile of [[3, 0], [-3, 0], [1, -3], [-1, 3]]) {
      const joueurs = [0, 1, 2, 3].map(() => ({ case: ile, balises: [ile], liaisons: [] }));
      plateau.montrer({ seq: seq += 5, siege: null, vue: { iles: [ile], tuiles: [], poses: [], offre: [], actif: 0, joueurs } }, null, { viser: null, coordonnees: false });
      plateau.animer([{ type: "pas", siege: 0, de: [0, 0], vers: ile, cout: 0, energie: 0 }, ...[3, 1, 1, 1].map((points, siege) => ({ type: "balise", siege, case: ile, points }))]);
      for (const a of cadre.getAnimations({ subtree: true })) { a.pause(); a.currentTime = 1200; }
      const svg = cadre.querySelector("svg")!.getBoundingClientRect();
      const boites = [...cadre.querySelectorAll(".gain rect")].map((r) => r.getBoundingClientRect());
      resultats.push({ nombre: boites.length, entiers: boites.every((b) => b.left >= svg.left && b.right <= svg.right && b.top >= svg.top && b.bottom <= svg.bottom),
        separes: boites.every((a, i) => boites.every((b, j) => i === j || a.bottom <= b.top + 0.5 || b.bottom <= a.top + 0.5)) });
    }
    plateau.animer([{ type: "conserve", siege: 0, gain: 2, energie: 2 }]);
    return { resultats, elan: cadre.querySelector(".elan-gagne text")?.textContent, points: cadre.querySelector(".gain text")!.textContent };
  });
  expect(vu).toEqual({ resultats: Array(4).fill({ nombre: 4, entiers: true, separes: true }), elan: "élan +2", points: "+3 pts" });
});

test("sans WebGL, le bouton du relief dit pourquoi rien ne change", async ({ playwright }) => {
  const navigateur = await playwright.chromium.launch({ args: ["--disable-3d-apis"] });
  const page = await nouvelle(navigateur);
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto("./");
  test.skip(await page.locator("script[data-relief]").count() === 0, "page construite sans la vue en relief");
  await page.getByRole("button", { name: "Jouer", exact: true }).click();
  await monTour(page).waitFor();
  await page.getByRole("button", { name: "Plateau en relief" }).click();
  await expect(page.locator(".sans-relief")).toHaveText("Le plateau en relief ne peut pas s'afficher ici. Le plateau à plat donne les mêmes informations.");
  await expect(page.locator(".sans-relief")).toHaveRole("status");
  await expect(page.locator(".plateau2d")).toBeVisible();
  // Sur un téléphone, la même raison se lit en entier dans le panneau du tour, sans rien pour la couvrir, jusqu'au geste suivant.
  const consigne = page.locator(".consigne"), raison = (await page.locator(".sans-relief").textContent())!;
  await expect(consigne).toHaveText(raison);
  await expect(consigne).toBeInViewport({ ratio: 1 });
  expect(await consigne.evaluate((e) => { const r = e.getBoundingClientRect(); return [r.top + 3, r.bottom - 3].every((y) => e.contains(document.elementFromPoint(r.left + 20, y))); })).toBe(true);
  await page.locator(".prise.possible").first().click();
  await expect(consigne).not.toHaveText(raison);
  await valider(page).click();
  await navigateur.close();
});

test("pose refusée : la raison, d'après ce qu'on voit sur la case", async ({ page }) => {
  await page.goto("./");
  await page.getByRole("button", { name: "Partie guidée" }).click();
  await jouerLeTourGuide(page, "1,0", 0, "3,0");
  await expect(dire(page)).toContainText("Tour 3 ");
  await monTour(page).waitFor();
  for (const [ou, raison] of [["0,0", "Le Port"], ["1,2", "Une île"], ["3,0", "Une île"], ["1,-1", "Un vent vient d'être posé ici"]]) {
    await page.locator(`.prise[data-case="${ou}"]`).click();
    await expect(page.locator(".consigne")).toContainText(raison!);
  }
});

test("sans script : pas de « Chargement… » qui ne finira jamais", async ({ browser }) => {
  const contexte = await browser.newContext({ baseURL: test.info().project.use.baseURL, javaScriptEnabled: false });
  const page = await contexte.newPage();
  await page.goto("./");
  await expect(page.locator("noscript p")).toHaveText("Rafalune a besoin de JavaScript."); // getByText ne lit pas noscript
  await expect(page.locator("noscript p")).toBeVisible();
  await expect(page.locator("#attente")).toBeHidden();
  await contexte.close();
});

test("vue en relief : absente tant qu'elle n'est pas livrée, puis chargée à la demande, et retour à plat si elle abandonne", async ({ page }) => {
  await page.goto("./");
  await page.getByRole("button", { name: "Partie guidée" }).click();
  await monTour(page).waitFor();
  if (!(await page.locator("script[data-relief]").count())) await expect(page.locator(".bascule")).toBeHidden();
  let chargements = 0;
  await page.route(/\/app\/vue3d\/index\.js$/, (r) => { chargements++; return r.fulfill({ contentType: "text/javascript", body: `
    export function creerPlateau3d(conteneur, langue, gestes) {
      const b = document.createElement("div"); b.id = "faux-relief"; conteneur.append(b);
      b.addEventListener("click", () => gestes.toucher([1, 0])); b.addEventListener("dblclick", () => gestes.abandonner());
      return { montrer(s, p) { b.textContent = langue + " " + s.seq + " " + (p?.etape ?? "") + " " + (p?.pose?.case ?? ""); }, animer() {}, detruire() { b.remove(); } };
    }` }); });
  await page.addInitScript(() => new MutationObserver(() => {
    document.querySelector<HTMLScriptElement>('script[src="app/main.js"]')?.setAttribute("data-relief", "./vue3d/index.js");
  }).observe(document, { childList: true, subtree: true }));
  await page.reload();
  await monTour(page).waitFor();
  expect(chargements).toBe(0);
  // La page Méthode le promet : ce choix n'est gardé que si l'on utilise le bouton.
  const choixGarde = () => page.evaluate((cle) => localStorage.getItem(cle), `${SLUG}.plateau`);
  expect(await choixGarde()).toBeNull();
  await page.getByRole("button", { name: "Plateau en relief" }).click();
  await expect(page.locator("#faux-relief")).toHaveText("fr 0 pose");
  await expect(page.locator(".plateau2d")).toHaveCount(0);
  expect(await choixGarde()).toBe("3d");
  // La vue en relief pose son bouton à .4rem du haut et .5rem du bord : celui-ci s'aligne dessus.
  await page.setViewportSize({ width: 1440, height: 900 });
  expect(await page.evaluate(() => {
    const [cadre, bouton] = [".plateau.relief", ".bascule"].map((c) => document.querySelector(c)!.getBoundingClientRect());
    return [bouton!.top - cadre!.top, cadre!.right - bouton!.right].map((x) => Math.round(x * 10) / 10);
  })).toEqual([6.4, 8]);
  await page.locator("#faux-relief").click();
  await expect(page.locator("#faux-relief")).toHaveText("fr 0 trajet 1,0");
  await page.locator("#faux-relief").dispatchEvent("dblclick");
  await expect(page.locator(".plateau2d .posee")).toBeVisible(); // le choix en cours n'est pas perdu
  await expect(page.getByRole("button", { name: "Plateau en relief" })).toBeVisible();
});

for (const [langue, chemin, texte] of [
  ["fr", "./", "Cette partie ne peut plus être ouverte : les règles du jeu ont changé"],
  ["en", "en/", "This game can no longer be opened: the rules have changed"],
] as const) {
  test(`règles changées, dit clairement (${langue})`, async ({ page }) => {
    let connexions = 0;
    await page.routeWebSocket(/\/ws$/, (ws) => {
      connexions++;
      ws.onMessage(() => {
        ws.send('{"v":1,"type":"refus","code":"partie_illisible"}');
        void ws.close({ code: 1008, reason: "partie_illisible" });
      });
    });
    await page.route("**/relectures/*", (r) => r.fulfill({ status: 410, json: { detail: { code: "partie_illisible", message: "x" } } }));
    await page.addInitScript((cle) => localStorage.setItem(cle, "ABCDEF"), `${SLUG}.salons`);
    await page.goto(`${chemin}?salon=ABCDEF`);
    await expect(page.getByText(texte)).toBeVisible();
    await page.waitForTimeout(1500);
    expect(connexions).toBe(1);
    await page.goto(`${chemin}?relecture=abc`);
    await expect(page.getByText(texte)).toBeVisible();
  });
}

test("code faux, salon inconnu, puis pages de règles et de méthode", async ({ page }) => {
  const erreurs: string[] = [];
  page.on("pageerror", (e) => erreurs.push(String(e)));
  await page.goto("./");
  await page.getByLabel("Code du salon").fill("abc");
  await page.getByRole("button", { name: "Rejoindre" }).click();
  await expect(page.getByRole("alert")).toHaveText("Un code a 6 lettres ou chiffres.");
  await page.getByLabel("Code du salon").fill("zzz-zzz");
  await page.getByRole("button", { name: "Rejoindre" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Salon ZZZZZZ");
  await page.getByRole("button", { name: "Rejoindre" }).click();
  await expect(page.getByRole("alert")).toContainText("n'existe pas");
  for (const [chemin, titre] of [["guide/", "Règles"], ["en/guide/", "Rules"], ["methode/", "Méthode"], ["en/method/", "Method"]]) {
    await page.goto(chemin!);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(titre!);
    expect(await debordement(page)).toBeLessThanOrEqual(0);
  }
  expect(erreurs).toEqual([]);
});
