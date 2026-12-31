/** Vue provisoire, en texte et en contrôles HTML : une partie entière se joue au clavier. */
import { type Case, type Dir, type MessageApercu, memeCase, type Tuile } from "./contrat.ts";
import { ecrire, el, remplir } from "./dom.ts";
import { direCase, direRefus, direTuile, type Textes } from "./textes.ts";
import type { Commandes, FabriqueVue, Situation } from "./vue.ts";

export const creerVueTexte: FabriqueVue = (conteneur, t, commandes) => {
  const plateau = el("section", { "aria-label": t.plateau });
  const composeur = el("div");
  conteneur.tabIndex = -1;
  conteneur.append(composeur, plateau);
  let jeu: Composeur | null = null;
  let montre = -1;

  return {
    afficher(s) {
      const focusDedans = composeur.contains(document.activeElement);
      if (s.seq !== montre || s.siege === null) {
        montre = s.seq;
        remplir(plateau, ...decrire(s, t));
        jeu = null;
      }
      if (s.jouable && !jeu) {
        jeu = new Composeur(s, t, commandes);
        remplir(composeur, jeu.racine);
      } else if (!s.jouable && !jeu) remplir(composeur);
      jeu?.activer(s.jouable);
      // Un contrôle désactivé ou retiré perd le focus : le garder ici, juste avant le prochain tour.
      if (focusDedans && !s.jouable) conteneur.focus();
    },
    animer() {
      // Le journal de la partie dit déjà le coup : une vue en texte n'a rien à animer.
    },
    detruire: () => conteneur.replaceChildren(),
  };
};

function decrire({ vue, noms }: Situation, t: Textes): HTMLElement[] {
  const balises = (ile: Case) => vue.joueurs.flatMap((j, s) => (j.balises.some((b) => memeCase(b, ile)) ? [noms[s]!] : []));
  return [
    el("h2", {}, t.plateau),
    el("h3", {}, t.iles),
    el("ul", {}, ...vue.iles.map((ile) => el("li", {}, `${direCase(t, ile)} : ${balises(ile).join(", ") || t.personne}`))),
    el("h3", {}, t.tuilesPosees),
    vue.tuiles.length
      ? el("ul", {}, ...vue.tuiles.map((x) => el("li", {}, `${direCase(t, x.case)} : ${direTuile(t, x.tuile, x.dir)}`)))
      : el("p", {}, t.aucuneTuile),
    el("h3", {}, t.offre),
    el("p", {}, vue.offre.map((x) => (x ? t.tuiles[x] : "—")).join(", ")),
    el("h3", {}, t.sac),
    el("p", {}, (Object.keys(vue.sac) as Tuile[]).map((x) => `${t.tuiles[x]} : ${vue.sac[x]}`).join(", ")),
  ];
}

/** Compose un coup : une tuile, une direction, une case, puis un trajet pas à pas, demandé au serveur. */
class Composeur {
  readonly racine: HTMLElement;
  readonly #s: Situation;
  readonly #t: Textes;
  readonly #commandes: Commandes;
  readonly #tuiles: HTMLInputElement[];
  readonly #sens: HTMLSelectElement;
  readonly #case: HTMLSelectElement;
  readonly #chemin = el("p", { tabindex: -1, class: "chemin" });
  readonly #bilan = el("p", { role: "status" });
  readonly #pas = el("div", { class: "choix" });
  readonly #reculer: HTMLButtonElement;
  readonly #conserver: HTMLButtonElement;
  readonly #engager: HTMLButtonElement;
  #trajet: Case[] = [];
  #valable = false;
  #actif = true;

  constructor(s: Situation, t: Textes, commandes: Commandes) {
    this.#s = s;
    this.#t = t;
    this.#commandes = commandes;
    const changer = () => {
      this.#trajet = [];
      void this.#demander(false);
    };
    const premiere = s.vue.offre.findIndex((x) => x !== null);
    this.#tuiles = s.vue.offre.map((tuile, place) =>
      el("input", { type: "radio", name: "tuile", value: place, checked: place === premiere, disabled: tuile === null, onchange: changer }));
    this.#sens = el("select", { id: "sens", onchange: changer }, ...t.sensNoms.map((nom, d) => el("option", { value: d }, nom)));
    this.#case = el("select", { id: "case", onchange: changer }, ...s.vue.poses.map((c, i) => el("option", { value: i }, direCase(t, c))));
    this.#reculer = el("button", { type: "button", onclick: () => { this.#trajet.pop(); void this.#demander(true); } }, t.reculer);
    this.#conserver = el("button", { type: "button", onclick: () => this.#jouer([]) }, t.conserver(s.regles.gain_conserver));
    this.#engager = el("button", { type: "button", class: "principal", onclick: () => this.#jouer(this.#trajet) }, t.engager);
    this.racine = el("section", { "aria-labelledby": "votre-tour", class: "composeur" },
      el("h2", { id: "votre-tour" }, t.votreTour),
      el("fieldset", {}, el("legend", {}, t.tuileAPoser),
        el("div", { class: "choix" }, ...s.vue.offre.map((tuile, i) => el("label", {}, this.#tuiles[i], tuile ? t.tuiles[tuile] : "—"))),
        el("label", { for: "sens" }, t.sens), this.#sens,
        el("label", { for: "case" }, t.casePose), this.#case),
      el("fieldset", {}, el("legend", {}, t.trajet), this.#chemin, this.#bilan, this.#pas, this.#reculer),
      el("div", { class: "choix" }, this.#engager, this.#conserver));
    void this.#demander(false);
  }

  /** Coup envoyé : tout se fige, mais le choix reste visible si le serveur le refuse. */
  activer(actif: boolean): void {
    if (actif && !this.#actif) void this.#demander(false);
    this.#actif = actif;
    for (const f of this.racine.querySelectorAll("fieldset")) f.disabled = !actif;
    this.#regler();
  }

  get #pose() {
    const place = this.#tuiles.findIndex((r) => r.checked);
    const tourbillon = this.#s.vue.offre[place] === "tourbillon";
    this.#sens.disabled = tourbillon;
    return { place, dir: (tourbillon ? 0 : Number(this.#sens.value)) as Dir, case: this.#s.vue.poses[Number(this.#case.value)]! };
  }

  #regler(): void {
    this.#reculer.disabled = this.#trajet.length === 0;
    this.#conserver.disabled = !this.#actif || !this.#valable;
    this.#engager.disabled = !this.#actif || !this.#valable || this.#trajet.length === 0;
  }

  /** `suivre` : les boutons vont être remplacés, donc le focus va au trajet, juste avant eux. */
  async #demander(suivre: boolean): Promise<void> {
    const t = this.#t;
    const moi = this.#s.vue.joueurs[this.#s.siege!]!;
    this.#valable = false;
    this.#regler();
    ecrire(this.#chemin, this.#trajet.length
      ? t.chemin([moi.case, ...this.#trajet].map((c) => direCase(t, c)))
      : t.depart(direCase(t, moi.case)));
    if (suivre) this.#chemin.focus();
    const reponse = await this.#commandes.apercu(this.#pose, this.#trajet);
    if (!reponse) return;
    if (reponse.type === "refus") {
      ecrire(this.#bilan, direRefus(t, reponse.code, reponse.motif));
      remplir(this.#pas);
      return;
    }
    this.#valable = true;
    ecrire(this.#bilan, t.bilan(reponse.cout, reponse.reste, reponse.score.total));
    this.#proposer(reponse);
    this.#regler();
  }

  #proposer({ voisines, atteignables }: MessageApercu): void {
    const t = this.#t;
    const bouton = (texte: string, suite: Case[]) =>
      el("button", { type: "button", onclick: () => { this.#trajet = [...this.#trajet, ...suite]; void this.#demander(true); } }, texte);
    const nommee = (c: Case) => this.#s.vue.iles.some((i) => memeCase(i, c)) || (c[0] === 0 && c[1] === 0);
    const loin = atteignables.filter((a) => a.par.length > 1 && nommee(a.case));
    remplir(this.#pas,
      ...loin.map((a) => bouton(t.allerA(direCase(t, a.case), a.cout), a.par)),
      ...voisines.map((v) => bouton(t.avancer(direCase(t, v.case), v.cout), [v.case])),
      !voisines.length && el("p", {}, t.sansIssue));
  }

  #jouer(trajet: Case[]): void {
    this.#commandes.jouer({ pose: this.#pose, trajet });
  }
}
