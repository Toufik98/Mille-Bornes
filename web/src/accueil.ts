/** Accueil : jouer seul, créer un salon, en rejoindre un. */
import { choixEquipage, type Ecran, type Page } from "./communs.ts";
import { ecrire, el, remplir } from "./dom.ts";
import { creerPartie, prendrePlace, Refus } from "./liaison.ts";
import { montrerExemple } from "./exemple.ts";
import { noterPlace } from "./memoire.ts";
import { direRefus } from "./textes.ts";
import { TEXTES_PLATEAU } from "./textesplateau.ts";
import { iconeEquipage, iconeIle, iconeTuile } from "./vue2d/formes.ts";

/** Codes tapés avec des espaces, des tirets ou en minuscules. */
export const nettoyerCode = (saisi: string): string => saisi.toUpperCase().replace(/[^A-Z0-9]/g, "");

export function ouvrirAccueil(racine: HTMLElement, page: Page): Ecran {
  const { t } = page;
  document.title = "Rafalune";
  const alerte = el("p", { role: "alert", class: "alerte" });
  const equipage = choixEquipage(page);
  const niveau = el("select", { id: "niveau" }, el("option", { value: "facile" }, t.facile), el("option", { value: "normal", selected: true }, t.normal));
  const code = el("input", { id: "code", autocomplete: "off", autocapitalize: "characters", spellcheck: "false", maxlength: 12, required: true });
  const derniere = page.memoire.lire("salons")?.split(" ")[0];

  const commencer = (demande: { mode: "salon" | "solo" | "guide"; niveau?: string }) => () => occuper(racine, alerte, page, async () => {
    const place = await creerPartie({ ...demande, jeton: page.jeton, equipage: equipage.valeur() });
    noterPlace(page.memoire, place.code);
    page.aller(`?salon=${place.code}`);
  });
  const rejoindre = (e: Event) => {
    e.preventDefault();
    const propre = nettoyerCode(code.value);
    if (propre.length !== 6) {
      ecrire(alerte, t.codeInvalide);
      code.focus();
    } else page.aller(`?salon=${propre}`);
  };

  const exemple = el("div", { class: "plateau exemple" });
  racine.dataset.ecran = "accueil";
  remplir(racine,
    el("h1", { tabindex: -1 }, t.titre), el("p", { class: "accroche" }, t.accroche), alerte,
    derniere && el("p", {}, el("a", { href: page.adresse(`?salon=${derniere}`) }, `${t.reprendrePartie} (${derniere})`)),
    exemple,
    el("section", { class: "seul" }, el("h2", { class: "lecteur" }, t.seul),
      el("div", { class: "reglages" }, equipage.racine, el("p", {}, el("label", { for: "niveau" }, t.niveau), niveau)),
      el("div", { class: "choix" },
        el("button", { type: "button", class: "principal", onclick: () => commencer({ mode: "solo", niveau: niveau.value })() }, t.jouer),
        el("button", { type: "button", onclick: commencer({ mode: "guide" }) }, t.guidee)),
      el("p", { class: "aide" }, t.guideeAide)),
    el("ol", { class: "etapes" }, ...TEXTES_PLATEAU[page.langue].etapes.map(([quoi, comment], i) =>
      el("li", {}, [iconeTuile("fourche", 0), iconeEquipage(0), iconeIle()][i]!, el("b", {}, quoi), " ", el("span", {}, comment)))),
    el("section", {}, el("h2", {}, t.aPlusieurs),
      el("button", { type: "button", onclick: commencer({ mode: "salon" }) }, t.creer), el("p", {}, t.creerAide),
      el("form", { onsubmit: rejoindre }, el("label", { for: "code" }, t.code), code, el("button", { type: "submit" }, t.rejoindre))));
  const plateau = montrerExemple(exemple, page.langue);
  return { fermer: () => plateau.detruire() };
}

/** Salon ouvert par un lien ou un code, où ce navigateur n'a pas encore de place. */
export function ouvrirEntree(racine: HTMLElement, page: Page, code: string, entrer: () => void): Ecran {
  const { t } = page;
  document.title = `${t.salon} ${code} · Rafalune`;
  const alerte = el("p", { role: "alert", class: "alerte" });
  const equipage = choixEquipage(page);
  const titre = el("h1", { tabindex: -1 }, `${t.salon} ${code}`);
  const prendre = (e: Event) => {
    e.preventDefault();
    void occuper(racine, alerte, page, async () => {
      try {
        await prendrePlace(code, page.jeton, equipage.valeur());
      } catch (erreur) {
        if (erreur instanceof Refus && erreur.libres) equipage.limiter(erreur.libres);
        throw erreur;
      }
      noterPlace(page.memoire, code);
      entrer();
    });
  };
  racine.dataset.ecran = "entree";
  remplir(racine, titre, alerte,
    el("form", { onsubmit: prendre }, equipage.racine, el("button", { type: "submit", class: "principal" }, t.rejoindre)),
    el("p", {}, el("a", { href: page.adresse("") }, t.accueil)));
  titre.focus();
  return { fermer() {} };
}

/** Une demande à la fois : les boutons ne répondent plus jusqu'à la réponse. */
async function occuper(racine: HTMLElement, alerte: HTMLElement, page: Page, action: () => Promise<void>): Promise<void> {
  if (racine.ariaBusy === "true") return;
  racine.ariaBusy = "true";
  ecrire(alerte, "");
  try {
    await action();
  } catch (erreur) {
    ecrire(alerte, direRefus(page.t, erreur instanceof Refus ? erreur.code : "autre"));
  } finally {
    racine.ariaBusy = "false";
  }
}
