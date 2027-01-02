/** Point d'entrée : l'adresse choisit l'écran. `?salon=CODE`, `?relecture=ID`, sinon l'accueil. */
import { nettoyerCode, ouvrirAccueil, ouvrirEntree } from "./accueil.ts";
import { creerJeu } from "./composeur.ts";
import { chargerEquipages, type Ecran, type Page } from "./communs.ts";
import { aUnePlace, memoireDuNavigateur, monJeton } from "./memoire.ts";
import { ouvrirPartie } from "./partie.ts";
import { ouvrirRelecture } from "./relecture.ts";
import { TEXTES } from "./textes.ts";

const racine = document.querySelector("main")!;
const langue = document.documentElement.lang === "en" ? "en" : "fr";
const memoire = memoireDuNavigateur();
let ecran: Ecran | null = null;
// Écrit à la construction quand la vue en relief est livrée ; chargée seulement si on la demande.
const relief = document.querySelector<HTMLScriptElement>("script[data-relief]")?.dataset.relief;
const creerVue = creerJeu(langue, memoire, relief ? new URL(relief, import.meta.url).href : null);

const page: Page = {
  langue, memoire, t: TEXTES[langue], jeton: monJeton(memoire), equipages: await chargerEquipages(),
  adresse: (recherche) => (langue === "en" ? "en/" : "./") + recherche,
  aller(recherche) {
    history.pushState(null, "", page.adresse(recherche));
    montrer();
  },
};

function montrer(): void {
  ecran?.fermer();
  const demande = new URLSearchParams(location.search);
  const code = nettoyerCode(demande.get("salon") ?? "");
  const relecture = demande.get("relecture");
  // L'autre langue garde le même écran.
  for (const lien of document.querySelectorAll<HTMLAnchorElement>("a[hreflang]")) lien.search = location.search;
  if (relecture) ecran = ouvrirRelecture(racine, page, relecture, creerVue);
  else if (!code) ecran = ouvrirAccueil(racine, page);
  else {
    const jouer = () => { ecran = ouvrirPartie(racine, page, code, creerVue); };
    if (aUnePlace(memoire, code)) jouer();
    else ecran = ouvrirEntree(racine, page, code, jouer);
  }
}

addEventListener("popstate", montrer);
montrer();
