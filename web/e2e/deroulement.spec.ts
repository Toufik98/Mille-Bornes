/** Un coup se joue, puis tout l'écran passe à l'état suivant d'un seul tenant. Et la fin dit pourquoi l'on gagne. */
import { expect, type Page, test } from "@playwright/test";
import type { Relecture, Vue } from "../src/contrat.ts";
import { joueur, observer, ouvrirPlace, releve, type Serveur, trajet, vue } from "./serveur.ts";

const MOI = "albatros", LUI = "goeland";
const depart = vue(1, [joueur(MOI), joueur(LUI, 0, { automate: true })]);
const apresMoi = vue(2, [joueur(MOI, 7, { case: [3, 0] }), joueur(LUI, 0, { automate: true })]);
const apresLui = vue(3, [joueur(MOI, 7, { case: [3, 0] }), joueur(LUI, 5, { automate: true, case: [-3, 0] })]);
const monCoup = trajet(0, [[1, 0], [2, 0], [3, 0]], 7), sonCoup = trajet(1, [[-1, 0], [-2, 0], [-3, 0]], 5);

async function valider(page: Page) {
  await page.locator(".prise.possible").first().click();
  await page.locator("#valider:enabled").click();
}
/** Comme le vrai serveur : mon coup, et tout de suite celui de l'automate. */
function deuxCoups(s: Serveur) {
  s.etat(1, apresMoi, "joueur", monCoup);
  s.etat(2, apresLui, "automate", sonCoup);
}
const aJour = (page: Page) => expect(page.locator(".composeur[data-actif=true]")).toBeVisible();

for (const langue of ["fr", "en"] as const) {
  test(`deux coups reçus ensemble : tout l'écran avance d'un seul tenant, après chaque coup (${langue})`, async ({ page }) => {
    const s = await ouvrirPlace(page, langue, depart, "guide");
    await aJour(page);
    await observer(page);
    await valider(page);
    await expect.poll(() => s.coups.length).toBe(1);
    deuxCoups(s);
    await expect(page.locator(".journal li")).toHaveCount(2);
    await aJour(page);
    const { images, annonces } = await releve(page);
    // Les trois états, dans l'ordre, et jamais un mélange de deux.
    const suite = images.map((i) => `${i.tableau} ${i.fiches} ${i.journal}`).filter((x, i, tous) => x !== tous[i - 1]);
    expect(suite).toEqual(["0,0 0,0 0", "7,0 7,0 1", "7,5 7,5 2"]);
    expect(images.filter((i) => i.haut !== i.panneau)).toEqual([]);
    // « À vous de jouer » et la leçon attendent que le pion de l'autre soit arrivé.
    expect(images.filter((i) => i.journal && i.haut && i.vole)).toEqual([]);
    expect(images.filter((i) => i.journal && i.lecon && !i.haut)).toEqual([]);
    expect(images.some((i) => i.vole)).toBe(true);
    // Une annonce par coup, dans l'ordre.
    const coups = annonces.filter((a) => /Albatros|Goéland|Gull|À vous|Your turn/.test(a));
    expect(coups).toHaveLength(2);
    expect(coups[0]).toMatch(langue === "fr" ? /^Albatros \(vous\).*\+7 sur l'île E.* Au tour de.*Goéland\.$/ : /^Albatross \(you\).*\+7 on island E.* Now playing: Gull\.$/);
    expect(coups[1]).toMatch(langue === "fr" ? /^Goéland \(automate\).*\+5 sur l'île D.* À vous de jouer\./ : /^Gull \(computer\).*\+5 on island D.* Your turn\./);
  });
}

test("mouvement réduit : à jour tout de suite, deux annonces dans l'ordre, gains lisibles sans mouvement", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const s = await ouvrirPlace(page, "fr", depart);
  await observer(page);
  deuxCoups(s);
  await expect(page.locator(".journal li")).toHaveCount(2, { timeout: 300 });
  await aJour(page);
  await expect(page.locator(".gain text")).toHaveText(["+7 pts", "+5 pts"]);
  expect(await page.evaluate(() => document.querySelector(".plateau2d")!.getAnimations({ subtree: true }).length)).toBe(0);
  const { annonces } = await releve(page);
  expect(annonces.map((a) => a.split(" ")[0])).toEqual(["Albatros", "Goéland"]);
  await expect(page.locator(".gain")).toHaveCount(0);
});

test("onglet caché : le coup en cours finit aussitôt, les suivants n'attendent pas, rien ne se rejoue au retour", async ({ page }) => {
  const s = await ouvrirPlace(page, "fr", depart);
  const cacher = (oui: boolean) => page.evaluate((v) => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => v });
    document.dispatchEvent(new Event("visibilitychange"));
  }, oui);
  s.etat(1, apresMoi, "joueur", monCoup);
  await expect.poll(() => page.evaluate(() => document.querySelector(".plateau2d")!.getAnimations({ subtree: true }).length)).toBeGreaterThan(0);
  await expect(page.locator(".journal li")).toHaveCount(0);
  await cacher(true);
  await expect(page.locator(".journal li")).toHaveCount(1, { timeout: 100 });
  s.etat(2, apresLui, "automate", sonCoup);
  await expect(page.locator(".journal li")).toHaveCount(2, { timeout: 300 });
  await expect(page.locator(".tour")).toContainText("Tour 3 sur 16. À vous de jouer.");
  await cacher(false);
  expect(await page.evaluate(() => [...document.querySelectorAll(".plateau2d .equipage")].filter((e) => e.getAnimations().length).length)).toBe(0);
});

test("coupure pendant un coup : au retour, l'écran saute à l'état du serveur et n'y revient pas en arrière", async ({ page }) => {
  const s = await ouvrirPlace(page, "fr", depart);
  const plusLoin = vue(7, [joueur(MOI, 20), joueur(LUI, 11, { automate: true })]);
  deuxCoups(s);
  s.accueil = () => s.etat(6, plusLoin);
  s.couper();
  await expect(page.locator(".tour")).toContainText("Tour 7 sur 16. À vous de jouer.", { timeout: 10_000 });
  await aJour(page);
  await expect(page.locator(".points b")).toHaveText(["20", "11"]);
  await page.waitForTimeout(2500); // plus long que les deux coups restés en route
  await expect(page.locator(".tour")).toContainText("Tour 7 sur 16. À vous de jouer.");
  await expect(page.locator(".points b")).toHaveText(["20", "11"]);
});

test("présence qui change pendant un coup : rien n'avance trop tôt, rien ne se répète", async ({ page }) => {
  const s = await ouvrirPlace(page, "fr", depart, "salon");
  await observer(page);
  s.etat(1, apresMoi, "joueur", monCoup);
  s.etat(1, apresMoi, null, [], { presents: [true, false] });
  await expect(page.locator(".journal li")).toHaveCount(0);
  await expect(page.locator(".journal li")).toHaveCount(1);
  s.etat(1, apresMoi, null, [], { presents: [true, true] });
  await page.waitForTimeout(200);
  const { annonces } = await releve(page);
  expect(annonces).toHaveLength(1);
});

// --- Fin ---

const balises = (n: number): [number, number][] => [[0, 0], ...([[3, 0], [1, 2], [-1, 3]] as [number, number][]).slice(0, n)];
const finie = (gagnants: number[], a: [balises: number, elan: number], b: [balises: number, elan: number], pointsDeB = 40): Vue => vue(17, [
  joueur(MOI, 40, { balises: balises(a[0]), energie: a[1] }), joueur(LUI, pointsDeB, { automate: true, balises: balises(b[0]), energie: b[1] }),
], { actif: null, fin: { gagnants, graine: "00" } });
const FINS = [
  { nom: "balises", vue: finie([1], [1, 4], [3, 0]), fr: "Égalité à 40 points : le nombre de balises départage, 3 contre 1.", en: "Tied at 40 points: the number of beacons decides, 3 to 1." },
  { nom: "élan", vue: finie([0], [2, 4], [2, 1]), fr: "Égalité à 40 points, avec autant de balises : l'élan restant départage, 4 contre 1.", en: "Tied at 40 points, with as many beacons: the momentum left decides, 4 to 1." },
  { nom: "vraie égalité", vue: finie([0, 1], [2, 1], [2, 1]), fr: "Mêmes points, mêmes balises et même élan : rien ne les départage.", en: "Same points, same beacons and same momentum: nothing separates them." },
  { nom: "sans égalité", vue: finie([0], [1, 0], [2, 3], 31), fr: null, en: null },
];
const plat = (texte: string) => texte.replace(/\u00a0/g, " ");

for (const langue of ["fr", "en"] as const) for (const fin of FINS) {
  test(`fin de partie, ${fin.nom} : la raison est écrite et dite, ici et dans la relecture (${langue})`, async ({ page }) => {
    const s = await ouvrirPlace(page, langue, depart);
    await observer(page);
    s.etat(1, fin.vue, "automate", sonCoup, { relecture: "abc" });
    await expect(page.locator(".resultat")).toBeVisible();
    const raison = fin[langue], ecran = plat(await page.locator("main").innerText()), resultat = plat(await page.locator(".resultat").innerText());
    const voix = (await releve(page)).annonces.map(plat);
    if (raison) expect(ecran).toContain(raison);
    else expect(ecran).not.toMatch(/Égalité|Tied/);
    expect(voix.filter((a) => a.includes(resultat))).toHaveLength(1);
    if (raison) expect(voix.at(-1)).toContain(raison);

    const partie: Relecture = { id: "abc", mode: "solo", graine: "00", empreinte: "00", finie_le: 0, expire_le: 2_000_000_000, depart,
      regles: { version: 1, tours_par_joueur: 8, energies: [3, 3], energie_max: 6, gain_conserver: 2, points_balise: 3, points_presence: 1, points_ile: 2, beneficiaire: "presents" },
      etapes: [{ seq: 1, origine: "automate", coup: { pose: { place: 0, dir: 0, case: [1, 0] }, trajet: [] }, evenements: sonCoup, vue: fin.vue }] };
    await page.route("**/relectures/*", (r) => r.fulfill({ json: partie }));
    await page.goto(`${langue === "en" ? "en/" : ""}?relecture=abc`);
    await page.getByRole("button", { name: langue === "fr" ? "Fin" : "End", exact: true }).click();
    const revue = plat(await page.locator("main").innerText());
    if (raison) expect(revue).toContain(raison);
    else expect(revue).not.toMatch(/Égalité|Tied/);
  });
}

test("relecture, 360 px : ni le plateau ni les boutons ne bougent d'un coup à l'autre, et chaque étape est dite une fois", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  const etape = (seq: number, v: Vue, evenements = sonCoup) => ({ seq, origine: "automate" as const, coup: { pose: { place: 0, dir: 0 as const, case: [1, 0] as [number, number] }, trajet: [] }, evenements, vue: v });
  await page.route("**/relectures/*", (r) => r.fulfill({ json: { id: "abc", mode: "solo", graine: "00", empreinte: "00", finie_le: 0, expire_le: 2_000_000_000, depart,
    regles: { version: 1, tours_par_joueur: 8, energies: [3, 3], energie_max: 6, gain_conserver: 2, points_balise: 3, points_presence: 1, points_ile: 2, beneficiaire: "presents" },
    etapes: [etape(1, apresMoi, monCoup), etape(2, apresLui), etape(3, finie([1], [1, 4], [3, 0]))] } }));
  await page.goto("?relecture=abc");
  const suivant = page.getByRole("button", { name: "Coup suivant" });
  const places = () => page.evaluate(() => [".plateau", ".choix button:nth-child(3)"].map((c) => Math.round(document.querySelector(c)!.getBoundingClientRect().top + scrollY)).join());
  await suivant.waitFor();
  await observer(page);
  const debut = await places();
  for (const [n, points] of [[1, "7,0"], [2, "7,5"], [3, "40,40"]] as const) {
    await suivant.click(); // sans attendre la fin du coup précédent
    await expect(page.locator("main")).toContainText(`Coup ${n} sur 3.`);
    expect((await page.locator(".scores tbody td:nth-child(2)").allTextContents()).join()).toBe(points);
    expect((await page.locator(".points b").allTextContents()).join()).toBe(points);
    expect(await places()).toBe(debut);
  }
  expect((await releve(page)).annonces.filter((a) => a.startsWith("Coup "))).toHaveLength(3);
});
