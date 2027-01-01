/** Ce qui se passe quand la page ne démarre pas, et quelles adresses existent. */
import { expect, test } from "@playwright/test";
import { NOM, SLUG } from "../src/textes.ts";

const LANGUES = [
  { langue: "fr", chemin: "./", attente: "Chargement…", message: "Le jeu n'a pas fini de se charger.", bouton: "Recharger", solo: "Partie guidée", absente: "Page introuvable", accueil: "Aller à l'accueil" },
  { langue: "en", chemin: "en/", attente: "Loading…", message: "The game has not finished loading.", bouton: "Reload", solo: "Guided game", absente: "Page not found", accueil: "Go to the home page" },
];

for (const { langue, chemin, attente, message, bouton, solo, absente, accueil } of LANGUES) {
  test(`module bloqué : un message, puis Recharger relance le jeu (${langue})`, async ({ page }) => {
    await page.route("**/app/memoire.js", (r) => r.abort());
    await page.goto(chemin);
    await expect(page.getByRole("alert")).toContainText(message);
    await expect(page.getByText(attente)).toBeHidden();
    await page.unroute("**/app/memoire.js");
    await page.getByRole("button", { name: bouton }).click();
    await expect(page.getByRole("button", { name: solo })).toBeVisible();
    await expect(page.getByText(message)).toHaveCount(0);
  });

  test(`module sans réponse : le message vient après 15 s, pas avant (${langue})`, async ({ page }) => {
    await page.clock.install();
    await page.route("**/app/memoire.js", () => {});
    await page.goto(chemin, { waitUntil: "commit" });
    await expect(page.getByText(attente)).toBeVisible();
    await page.clock.runFor(14_000);
    await expect(page.getByRole("alert")).toBeHidden();
    await page.clock.runFor(2_000);
    await expect(page.getByRole("alert")).toContainText(message);
  });

  test(`adresse inconnue : 404 et un lien vers l'accueil (${langue})`, async ({ page }) => {
    const reponse = await page.goto(`${chemin}rien/ici?salon=ABCDEF`);
    expect(reponse!.status()).toBe(404);
    expect(reponse!.headers()["content-security-policy"]).toContain("default-src 'none'");
    await expect(page.locator("html")).toHaveAttribute("lang", langue);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(absente);
    await page.getByRole("link", { name: accueil }).click();
    await expect(page.getByRole("button", { name: solo })).toBeVisible();
  });

  test(`salon et relecture s'ouvrent par leur adresse (${langue})`, async ({ page, request }) => {
    // Avec et sans barre finale pour l'anglais.
    for (const debut of langue === "en" ? ["en/", "en"] : ["./"]) {
      const salon = await page.goto(`${debut}?salon=ABCDEF`);
      expect(salon!.status()).toBe(200);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(langue === "fr" ? "Salon ABCDEF" : "Room ABCDEF");
      expect((await page.goto(`${debut}?relecture=abc`))!.status()).toBe(200);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(langue === "fr" ? "Relecture" : "Replay");
      await expect(page.getByRole("status")).toContainText(langue === "fr" ? "n'existe pas" : "does not exist");
      await expect(page.getByText(message)).toHaveCount(0);
    }
    expect((await request.get(`/projects/${SLUG}/absent.js`)).status()).toBe(404);
  });
}

test("le jeu démarré n'affiche jamais le message de secours", async ({ page }) => {
  await page.clock.install();
  await page.goto("./");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(NOM);
  await expect(page.getByRole("button", { name: "Partie guidée" })).toBeVisible();
  await page.clock.runFor(20_000);
  await page.evaluate(() => dispatchEvent(new ErrorEvent("error")));
  await expect(page.locator("#secours")).toHaveCount(0);
});
