import { execSync } from "node:child_process";
import { type Browser, expect, type Page, test } from "@playwright/test";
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

/** Un tour au clavier : la première destination proposée si elle existe, sinon rester. */
async function jouerAuClavier(page: Page) {
  const engager = page.locator(".composeur > .choix button").first();
  const rester = page.locator(".composeur > .choix button").nth(1);
  await expect(rester).toBeEnabled();
  await atteindre(page, ".composeur input[type=radio]:checked");
  await atteindre(page, "#case");
  await page.keyboard.press("ArrowDown");
  await expect(rester).toBeEnabled();
  if (await page.locator("fieldset .choix button").count()) {
    await atteindre(page, "fieldset .choix button");
    await page.keyboard.press("Enter");
    await expect(engager).toBeEnabled();
    await expect(page.locator(".chemin")).toBeFocused();
    await atteindre(page, ".composeur > .choix button:first-child");
  } else await atteindre(page, ".composeur > .choix button:nth-child(2)");
  await page.keyboard.press("Enter");
}

async function jouerALaSouris(page: Page) {
  const rester = page.locator(".composeur > .choix button").nth(1);
  await expect(rester).toBeEnabled();
  await rester.click();
}

const nouvelle = (navigateur: Browser, locale = "fr-FR") =>
  navigateur.newContext({ baseURL: test.info().project.use.baseURL, locale, viewport: { width: 360, height: 740 } }).then((c) => c.newPage());

test("deux navigateurs : partie entière, serveur tué au milieu, page rechargée, fin et relecture", async ({ page: a, playwright }) => {
  test.setTimeout(240_000);
  const autre = await playwright.chromium.launch();
  const b = await nouvelle(autre, "en-GB");
  await a.goto("./");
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
    const actif = await Promise.any(pages.map(async (p) => { await p.locator(".composeur").waitFor({ timeout: 15_000 }); return p; }));
    if (joues === 8) {
      execSync(process.env.REDEMARRER ?? "false", { stdio: "pipe" });
      for (const p of pages) await expect(p.locator(".liaison p")).toBeEmpty({ timeout: 40_000 });
    }
    if (joues === 11) await b.reload();
    if (joues === 11) await expect(dire(b)).toHaveText(/Turn 12 /);
    const joueur = joues === 8 || joues === 11 ? await Promise.any(pages.map(async (p) => { await p.locator(".composeur").waitFor({ timeout: 15_000 }); return p; })) : actif;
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
  for (;;) {
    await page.locator(".composeur, .resultat").first().waitFor();
    if (await page.locator(".resultat").isVisible()) break;
    const avant = await seq(page);
    await jouerAuClavier(page);
    await expect.poll(() => seq(page)).toBeGreaterThan(avant);
    await expect(page.locator(".composeur button:enabled, .resultat").first()).toBeVisible();
  }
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
  await expect(page.locator(".composeur")).toBeVisible();
  const seconde = await context.newPage();
  await seconde.goto(page.url());
  await expect(seconde.locator(".composeur")).toBeVisible();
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
  await page.getByLabel("Case où la poser").selectOption({ label: "(1, 0)" });
  await page.getByRole("button", { name: "Aller à (3, 0)" }).click();
  await page.getByRole("button", { name: "Poser et partir" }).click();
  await expect(page.locator(".lecon")).toContainText("Posez le Courant en (2, 1)");
  await page.getByRole("button", { name: "Passer l'explication" }).click();
  await expect(page.locator(".lecon")).toBeHidden();
  await jouerALaSouris(page);
  await expect(page.locator(".composeur button:enabled").first()).toBeVisible();
  await expect(page.locator(".lecon")).toBeHidden();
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
