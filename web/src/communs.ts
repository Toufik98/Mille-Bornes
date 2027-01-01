/** Morceaux communs aux écrans. */
import type { Langue, Regles, Vue } from "./contrat.ts";
import { ecrire, el } from "./dom.ts";
import { lireEquipages, type NomEquipage } from "./liaison.ts";
import type { Memoire } from "./memoire.ts";
import { direCase, type Textes } from "./textes.ts";
import { iconeEquipage } from "./vue2d/formes.ts";

/** Ce que main.ts donne à chaque écran. */
export interface Page {
  langue: Langue;
  t: Textes;
  memoire: Memoire;
  jeton: string;
  equipages: NomEquipage[];
  /** Adresse d'un écran dans la même langue ; "" pour l'accueil. */
  adresse(recherche: string): string;
  /** Change d'écran sans recharger. */
  aller(recherche: string): void;
}

/** Un écran affiché ; `fermer` arrête ses minuteries et sa connexion. */
export interface Ecran { fermer(): void }

/** Les noms ne sont qu'un habillage : sans eux, l'identifiant suffit à jouer. */
export async function chargerEquipages(): Promise<NomEquipage[]> {
  try { return await lireEquipages(); } catch { return []; }
}

export const nommer = (page: Page, id: string): string =>
  page.equipages.find((e) => e.id === id)?.[page.langue] ?? id[0]!.toUpperCase() + id.slice(1);

export const nomsDesSieges = (page: Page, vue: Vue, siege: number | null): string[] =>
  vue.joueurs.map((j, s) => nommer(page, j.equipage) + (s === siege ? ` (${page.t.vous})` : ""));

export function choixEquipage(page: Page, libres: string[] | null = null): { racine: HTMLElement; valeur(): string | null; limiter(libres: string[]): void } {
  const options = (permis: string[] | null) => [
    el("option", { value: "" }, page.t.auHasard),
    ...page.equipages.filter((e) => !permis || permis.includes(e.id)).map((e) => el("option", { value: e.id }, e[page.langue])),
  ];
  const liste = el("select", { id: "equipage" }, ...options(libres));
  return {
    racine: el("p", {}, el("label", { for: "equipage" }, page.t.equipage), liste),
    valeur: () => liste.value || null,
    limiter: (permis) => liste.replaceChildren(...options(permis)),
  };
}

/** Lien à envoyer, avec un bouton pour le copier. */
export function lienACopier(page: Page, id: string, titre: string, recherche: string): HTMLElement {
  const champ = el("input", { id, readonly: true, value: new URL(page.adresse(recherche), document.baseURI).href, onfocus: () => champ.select() });
  const suite = el("span", { role: "status" });
  const copier = async () => {
    try {
      await navigator.clipboard.writeText(champ.value);
      ecrire(suite, page.t.copie);
    } catch {
      champ.focus();
      ecrire(suite, page.t.aCopier);
    }
  };
  return el("div", { class: "lien" }, el("label", { for: id }, titre), champ,
    el("button", { type: "button", onclick: () => void copier() }, page.t.copier), suite);
}

/** Annonces d'un écran au lecteur d'écran : une par évènement, dans l'ordre. Un ajout n'efface pas le précédent, peut-être encore en train d'être lu. */
export function annonces(): { racine: HTMLElement; dire(texte: string): void } {
  const racine = el("div", { role: "log", class: "lecteur annonces" });
  return {
    racine,
    dire(texte) {
      racine.append(el("p", {}, texte));
      while (racine.children.length > 6) racine.firstChild!.remove();
    },
  };
}

export function tableauDesScores(page: Page, vue: Vue, noms: string[], presents: boolean[] | null): HTMLTableElement {
  const { t } = page;
  return el("table", {},
    el("caption", {}, t.scores),
    el("thead", {}, el("tr", {}, ...t.colonnes.map((c) => el("th", { scope: "col" }, c)))),
    el("tbody", {}, ...vue.joueurs.map((j, s) => el("tr", { class: s === vue.actif && "actif" },
      el("th", { scope: "row" }, iconeEquipage(s), el("span", {}, noms[s]!),
        j.automate && el("small", {}, ` ${t.automate}`),
        !j.automate && presents?.[s] === false && el("small", {}, ` ${t.absent}`)),
      ...[j.score.total, j.score.balises, j.score.liaisons, j.energie, direCase(t, j.case, vue.iles)].map((v) => el("td", {}, String(v)))))));
}

export const direTour = (t: Textes, vue: Vue, regles: Regles): string =>
  t.tour(vue.numero, regles.tours_par_joueur * vue.joueurs.length);
