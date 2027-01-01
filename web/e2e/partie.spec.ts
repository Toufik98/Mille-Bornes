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

/** Un tour sur le plateau : une case de ciel, puis une île si l'élan le permet. `agir` clique ou touche. */
async function jouerSurLePlateau(page: Page, agir: (cible: Locator) => Promise<void>) {
  await monTour(page).waitFor();
  await agir(page.locator(".prise.possible").first());
  await expect(valider(page)).toBeEnabled();
  const ile = (await page.locator("#destination option").allTextContents()).find((x) => x.includes("(île)"));
  if (ile) {
    await agir(page.locator(`.prise[data-case="${/-?\d+, -?\d+/.exec(ile)![0].replace(" ", "")}"]`));
    await expect(page.locator(".bilan")).toContainText("Coût");
  }
  await agir(valider(page));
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

test("deux navigateurs : partie entière, serveur tué au milieu, page rechargée, fin et relecture", async ({ page: a, playwright }) => {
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
  const cases = (p: Page) => p.locator(".scores tbody td").allTextContents();
  const finales = (await cases(a)).map((x) => x.replace("Port", "Harbour"));
  expect(finales).toEqual(await cases(b));

  await a.getByRole("link", { name: "Revoir la partie" }).click();
  await expect(a.getByText("Avant le premier coup")).toBeVisible();
  await a.getByRole("button", { name: "Coup suivant" }).click();
  await expect(a.getByText(/^Coup 1 sur /)).toBeVisible();
  await a.getByRole("button", { name: "Fin" }).click();
  expect((await cases(a)).map((x) => x.replace("Port", "Harbour"))).toEqual(finales);
  expect(await debordement(a)).toBeLessThanOrEqual(0);
  // Le lien suffit à une personne qui n'a pas joué.
  const c = await nouvelle(autre);
  await c.goto(a.url());
  await expect(c.getByText("Avant le premier coup")).toBeVisible();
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
  await expect(page.getByText("Avant le premier coup")).toBeVisible();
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
  await expect(page.locator(".lecon")).toContainText("Posez le Courant en (1, 0)");
  await page.getByRole("button", { name: "Choisir dans une liste" }).click();
  await page.locator("#case").selectOption({ label: "(1, 0)" });
  await page.getByLabel("Destination").selectOption({ label: "(3, 0) (île), coût 2" });
  await page.getByRole("button", { name: "Y aller" }).click();
  await expect(page.locator(".bilan")).toHaveText("Coût 2, élan restant 1. Points : 7 (+7).");
  await page.getByRole("button", { name: "Poser et partir" }).click();
  await expect(page.locator(".lecon")).toContainText("Posez le Courant en (2, 1)");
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
    expect(erreurs).toEqual([]);
    await contexte.close();
  });
}

test("tout s'annule avant de valider, et rien ne part avant", async ({ page }) => {
  const coups: unknown[] = [];
  page.on("websocket", (ws) => ws.on("framesent", (f) => { if (JSON.parse(String(f.payload)).type === "coup") coups.push(f.payload); }));
  await page.goto("./");
  await page.getByRole("button", { name: "Partie guidée" }).click();
  await monTour(page).waitFor();
  const posee = page.locator(".posee .signe").first();
  await expect(page.locator("#annuler")).toBeDisabled();
  await page.locator('[data-case="0,0"]').click({ force: true }); // le Port : refusé, sans rien changer
  await expect(page.locator(".consigne")).toHaveText("On ne peut pas poser de vent ici. Touchez une case éclairée.");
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
  await expect(dire(page)).toContainText("Tour 3 ");
  await expect(page.locator(".equipages li").first()).toHaveAttribute("aria-current", "true"); // le coup adverse est à l'écran
  // Ce que deviennent les animations du coup adverse : finies, ou coupées.
  const sort = page.evaluate(async () => {
    const fins = await Promise.allSettled(document.getAnimations().map((a) => a.finished));
    return fins.map((f) => f.status);
  });
  await page.locator('[data-case="2,1"]').click();
  await expect(valider(page)).toBeEnabled(); // l'aperçu est arrivé
  await expect(page.locator(".posee")).toBeVisible();
  expect(await page.evaluate(() => document.getAnimations().length)).toBeGreaterThan(0);
  const resultat = await sort;
  expect(resultat.length).toBeGreaterThan(2);
  expect(new Set(resultat)).toEqual(new Set(["fulfilled"]));
  await expect(page.locator(".posee")).toBeVisible();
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
