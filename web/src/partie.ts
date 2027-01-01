/** Un salon, de l'attente à l'écran de fin. Le plateau lui-même est confié à une vue (vue.ts). */
import { type Ecran, direTour, lienACopier, nommer, nomsDesSieges, type Page, tableauDesScores } from "./communs.ts";
import type { MessageRefus } from "./contrat.ts";
import { ecrire, el, remplir } from "./dom.ts";
import { Etat } from "./etat.ts";
import { conseiller } from "./guide.ts";
import { creerPartie, type EtatLiaison, lancerPartie, Liaison, Refus } from "./liaison.ts";
import { noterPlace, oublierPlace } from "./memoire.ts";
import { direCoup, direRefus } from "./textes.ts";
import type { FabriqueVue, VuePlateau } from "./vue.ts";

const COUPS_AU_JOURNAL = 8;
const BIENTOT_MS = 10_000;

export function ouvrirPartie(racine: HTMLElement, page: Page, code: string, creerVue: FabriqueVue): Ecran {
  const { t } = page;
  const etat = new Etat();
  let vuePlateau: VuePlateau | null = null;
  let ecran: "salon" | "partie" | "fin" | null = null;
  /** L'explication passée le reste après un rechargement de cette partie. */
  let guidee = page.memoire.lire("guide") !== code;
  let prevenu = false;

  const titre = el("h1", { tabindex: -1 }, t.titre);
  const liaisonDit = el("p", { role: "status" });
  const liaisonBouton = el("button", { type: "button", hidden: true, onclick: () => liaison.reessayer() });
  const alerte = el("p", { role: "alert", class: "alerte" });
  const corps = el("div", { class: "corps" });
  remplir(racine, titre, el("div", { class: "liaison" }, liaisonDit, liaisonBouton), alerte, corps);

  // Parties de l'écran de jeu, gardées d'un état à l'autre.
  const tour = el("p", { role: "status", class: "tour" });
  const temps = el("p", { class: "temps" });
  const bientot = el("p", { role: "status", class: "lecteur" });
  const remplacement = el("div", { class: "alerte" });
  const lecon = el("div", { class: "lecon" });
  const scores = el("div", { class: "scores" });
  const plateau = el("div");
  const journal = el("ol", { reversed: true });
  const dernierCoup = el("p", { role: "status", class: "lecteur" });

  const liaison = new Liaison(code, page.jeton, {
    salon(message) {
      etat.recevoirSalon(message);
      noterPlace(page.memoire, code);
      if (!message.lance) montrerSalon();
    },
    etat(message) {
      const joue = etat.recevoir(message);
      prevenu = false;
      if (message.vue.fin && ecran !== "fin") montrerFin();
      const ouvre = !message.vue.fin && ecran !== "partie";
      if (ouvre) montrerPartie();
      afficher();
      // Sur un petit écran, le plateau et le choix occupent toute la place : y venir dès le début.
      if (ouvre && matchMedia("(max-width: 59.99rem), (max-height: 37.5rem)").matches) tour.parentElement!.scrollIntoView();
      if (joue) {
        ecrire(alerte, "");
        raconter();
        vuePlateau?.animer(message.evenements);
      }
    },
    refus(refus: MessageRefus) {
      ecrire(alerte, direRefus(t, refus.code, refus.motif));
      afficher();
    },
    liaison: montrerLiaison,
  }, page.memoire);

  function montrerLiaison(e: EtatLiaison): void {
    const texte = e.sorte === "ouverte" ? ""
      : e.sorte === "ouverture" ? (etat.salon ? liaisonDit.textContent! : t.liaison.ouverture)
      : e.sorte === "coupee" ? (e.raison ? t.liaison.pleine : t.liaison.coupee)
      : direRefus(t, e.raison);
    ecrire(liaisonDit, texte);
    // Une place inconnue ou une partie illisible ne reviendra pas : seul l'accueil est utile.
    liaisonBouton.hidden = !(e.sorte === "coupee" || (e.sorte === "finie" && (e.raison === "remplacee" || e.raison === "debit")));
    ecrire(liaisonBouton, e.sorte === "finie" ? t.liaison.rouvrir : t.liaison.essayer);
    if (e.sorte === "finie" && (e.raison === "inconnu" || e.raison === "partie_illisible")) {
      oublierPlace(page.memoire, code);
      vuePlateau?.detruire();
      vuePlateau = null;
      ecran = null;
      remplir(corps, el("p", {}, el("a", { href: page.adresse("") }, t.accueil)));
    } else if (etat.partie) afficher();
  }

  function changer(nouveau: typeof ecran, texte: string): void {
    ecran = nouveau;
    racine.dataset.ecran = nouveau ?? "";
    vuePlateau?.detruire();
    vuePlateau = null;
    ecrire(titre, texte);
    document.title = `${texte} · ${t.titre}`;
    ecrire(alerte, "");
    titre.focus();
  }

  // --- Salon d'attente ---

  function montrerSalon(): void {
    const salon = etat.salon!;
    if (ecran !== "salon") {
      changer("salon", `${t.salon} ${code}`);
      remplir(corps, lienACopier(page, "invitation", t.invitation, `?salon=${code}`), el("h2", {}, t.joueurs),
        el("ul", { id: "places" }), el("p", { id: "attente", role: "status" }), el("button", { type: "button", class: "principal", id: "lancer", onclick: () => void lancer() }, t.lancer));
    }
    const chef = salon.rang === salon.createur;
    const assez = salon.places.length > 1;
    remplir(corps.querySelector("#places")!, ...salon.places.map((p) => el("li", {},
      nommer(page, p.equipage), p.rang === salon.rang && ` (${t.vous})`, !p.present && el("small", {}, ` ${t.absent}`))));
    ecrire(corps.querySelector("#attente")!, !assez ? t.attendreAutres : chef ? "" : t.attendreCreateur);
    const bouton = corps.querySelector<HTMLButtonElement>("#lancer")!;
    bouton.hidden = !chef;
    bouton.disabled = !assez;
  }

  async function lancer(): Promise<void> {
    ecrire(alerte, "");
    try {
      await lancerPartie(code, page.jeton); // la suite arrive par la connexion
    } catch (erreur) {
      ecrire(alerte, direRefus(t, erreur instanceof Refus ? erreur.code : "autre"));
    }
  }

  // --- Partie ---

  function creerPlateau(): void {
    remplir(plateau);
    vuePlateau = creerVue(plateau, t, {
      jouer(coup) {
        ecrire(alerte, "");
        liaison.jouer(coup, etat.partie!.seq);
        afficher();
      },
      apercu: (pose, trajet) => liaison.apercu(pose, trajet, etat.partie!.seq),
    });
  }

  function montrerPartie(): void {
    changer("partie", t.titre);
    remplir(corps, el("div", { class: "etat" }, tour, temps), bientot, remplacement, lecon, plateau, scores, el("section", { class: "journal" }, el("h2", {}, t.journal), dernierCoup, journal));
    creerPlateau();
  }

  function afficher(): void {
    const partie = etat.partie;
    if (!partie || !ecran || ecran === "salon") return;
    const { vue, regles, siege } = partie;
    const noms = nomsDesSieges(page, vue, siege);
    remplir(scores, tableauDesScores(page, vue, noms, partie.presents));
    const enAttente = liaison.coupEnAttente;
    const conseil = ecran === "partie" && guidee && etat.salon?.mode === "guide" ? conseiller(partie, t) : null;
    if (ecran === "partie") {
      ecrire(tour, `${direTour(t, vue, regles)}. ${enAttente ? t.coupEnvoye : etat.aMoi && !etat.remplace ? t.aVous : t.aLui(noms[vue.actif!]!)}`);
      if (etat.remplace !== remplacement.hasChildNodes()) {
        remplir(remplacement, ...(etat.remplace
          ? [el("p", {}, t.remplace), el("button", { type: "button", onclick: () => liaison.reprendre() }, t.reprendre)] : []));
      }
      if ((conseil?.texte ?? "") !== (lecon.firstChild?.textContent ?? "")) {
        remplir(lecon, ...(conseil ? [el("p", { role: "status" }, conseil.texte),
          el("button", { type: "button", onclick: () => { guidee = false; page.memoire.ecrire("guide", code); afficher(); titre.focus(); } }, t.guide.passer)] : []));
      }
      battre();
    }
    vuePlateau?.afficher({ seq: partie.seq, vue, regles, siege, noms, jouable: etat.aMoi && !etat.remplace && !enAttente, visee: conseil?.visee ?? null });
  }

  function raconter(): void {
    const { evenements, origine, vue, siege, seq } = etat.partie!;
    const auteur = (seq - 1) % vue.joueurs.length;
    const phrase = direCoup(t, evenements, nomsDesSieges(page, vue, siege), auteur, origine!, vue.iles);
    ecrire(dernierCoup, phrase);
    journal.prepend(el("li", { value: seq }, phrase));
    while (journal.children.length > COUPS_AU_JOURNAL) journal.lastChild!.remove();
  }

  /** Temps restant, d'après la durée reçue : voir etat.ts. */
  function battre(): void {
    const reste = etat.partie?.vue.fin ? null : etat.reste;
    ecrire(temps, reste === null ? "" : t.reste(Math.ceil(reste / 1000)));
    if (reste !== null && reste < BIENTOT_MS && etat.aMoi && !prevenu) {
      prevenu = true;
      ecrire(bientot, t.bientot);
    } else if (!prevenu) ecrire(bientot, "");
  }

  // --- Fin ---

  function montrerFin(): void {
    const { vue, siege, relecture } = etat.partie!;
    changer("fin", t.fini);
    const { gagnants } = vue.fin!;
    const recherche = `?relecture=${relecture}`;
    remplir(corps,
      el("p", { class: "resultat" }, gagnants.includes(siege) && gagnants.length === 1 ? t.gagne : t.gagnant(gagnants.map((g) => nomsDesSieges(page, vue, siege)[g]!))),
      el("div", { class: "choix suites" },
        el("button", { type: "button", class: "principal", id: "rejouer", onclick: () => void rejouer() }, { solo: t.rejouer, guide: t.vraiePartie, salon: t.nouveauSalon }[etat.salon!.mode]),
        relecture && el("a", { href: page.adresse(recherche), class: "bouton", onclick: suivre(page, recherche) }, t.revoir),
        el("a", { href: page.adresse(""), class: "bouton", onclick: suivre(page, "") }, t.accueil)),
      relecture && lienACopier(page, "lien-relecture", t.lienRelecture, recherche),
      plateau, scores, el("section", { class: "journal" }, el("h2", {}, t.journal), dernierCoup, journal));
    creerPlateau();
  }

  /** Mêmes réglages et même équipage. Après la partie guidée, la suite est une partie seul contre l'automate facile ; à plusieurs, un salon à partager. */
  async function rejouer(): Promise<void> {
    const bouton = corps.querySelector<HTMLButtonElement>("#rejouer")!;
    bouton.disabled = true;
    ecrire(alerte, "");
    const { mode, niveau } = etat.salon!;
    try {
      const place = await creerPartie({ jeton: page.jeton, equipage: etat.partie!.vue.joueurs[etat.partie!.siege]!.equipage,
        ...(mode === "salon" ? { mode } : { mode: "solo", niveau: niveau ?? "facile" }) });
      noterPlace(page.memoire, place.code);
      page.aller(`?salon=${place.code}`);
    } catch (erreur) {
      bouton.disabled = false;
      ecrire(alerte, direRefus(t, erreur instanceof Refus ? erreur.code : "autre"));
    }
  }

  const horloge = setInterval(battre, 500);
  const revenir = () => liaison.reessayer();
  addEventListener("online", revenir);
  liaison.ouvrir();
  return {
    fermer() {
      clearInterval(horloge);
      removeEventListener("online", revenir);
      liaison.fermer();
      vuePlateau?.detruire();
    },
  };
}

/** Lien ordinaire, suivi sans recharger quand le navigateur l'aurait ouvert ici. */
export const suivre = (page: Page, recherche: string) => (e: Event) => {
  const clic = e as MouseEvent;
  if (clic.ctrlKey || clic.metaKey || clic.shiftKey) return;
  e.preventDefault();
  page.aller(recherche);
};
