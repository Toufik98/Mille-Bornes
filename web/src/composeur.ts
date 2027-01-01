/** Écran de jeu : équipages, plateau et composeur. Le composeur est seul maître du coup en préparation ; le plateau,
 *  à plat ou en relief, ne fait que le montrer et signaler la case touchée. Cases, coûts et points viennent du serveur. */
import { type Case, type Dir, type Evenement, type Langue, memeCase, type MessageApercu, type Tuile } from "./contrat.ts";
import { ecrire, el, remplir } from "./dom.ts";
import type { Memoire } from "./memoire.ts";
import type { FabriquePlateau, Plateau, Preparation, Reperes } from "./plateau.ts";
import { direCase, direRefus, direTuile, type Textes } from "./textes.ts";
import { TEXTES_PLATEAU, type TextesPlateau } from "./textesplateau.ts";
import { iconeEquipage, iconeTuile } from "./vue2d/formes.ts";
import { creerPlateau2d } from "./vue2d/index.ts";
import type { Commandes, FabriqueVue, Situation } from "./vue.ts";

/** `relief` : adresse du module 3D, ou null s'il n'est pas livré. */
export const creerJeu = (langue: Langue, memoire: Memoire, relief: string | null): FabriqueVue => (conteneur, t, commandes) => {
  const p = TEXTES_PLATEAU[langue];
  const equipages = el("ul", { class: "equipages" });
  const cadre = el("div", { class: "plateau" });
  const mots = el("div");
  const bascule = el("button", { type: "button", class: "bascule", hidden: !relief, onclick: () => void basculer(!enRelief).then(revenirAuPlateau) }, p.relief);
  const sansRelief = el("p", { class: "sans-relief", role: "status" });
  const composeur = new Composeur(t, p, commandes, () => montrerPlateau());
  conteneur.classList.add("vue");
  remplir(conteneur, equipages, el("div", { class: "scene" }, cadre, bascule, sansRelief), composeur.racine, el("details", { class: "mots" }, el("summary", {}, p.mots), mots));

  let plateau: Plateau;
  let enRelief = false;
  let demande = 0;
  let detruit = false;
  let montree: Situation | null = null;
  /** Situation du plateau : la même, sauf pendant qu'il joue un coup. */
  let auPlateau: Situation | null = null;

  const gestes = { toucher: (c: Case) => composeur.toucher(c), abandonner: () => { void basculer(false); refuserRelief(); } };
  /** Le panneau du tour peut couvrir le bas du plateau : la raison s'écrit aussi dedans, à la place de la consigne, jusqu'au geste suivant. */
  const refuserRelief = () => { ecrire(sansRelief, p.sansRelief); composeur.prevenir(p.sansRelief); };
  const poserPlateau = (fabrique: FabriquePlateau) => {
    plateau?.detruire();
    remplir(cadre);
    plateau = fabrique(cadre, langue, gestes);
    montrerPlateau();
  };
  function montrerPlateau(): void {
    if (auPlateau) plateau.montrer(auPlateau, composeur.preparation, composeur.reperes);
  }

  /** Le bouton peut être plus bas que le plateau : après l'avoir touché, revoir ce qui a changé. */
  function revenirAuPlateau(): void {
    if (detruit) return;
    const { top, bottom } = cadre.getBoundingClientRect(), choix = composeur.racine.hidden ? Infinity : composeur.racine.getBoundingClientRect().top;
    if (top < 0 || bottom > choix + 1) (composeur.racine.hidden ? cadre : conteneur.parentElement!).scrollIntoView();
  }
  async function basculer(vers: boolean): Promise<void> {
    const moi = ++demande;
    ecrire(sansRelief, "");
    memoire.ecrire("plateau", vers ? "3d" : "2d");
    if (vers && relief) {
      bascule.disabled = true;
      try {
        const { creerPlateau3d } = await import(relief) as { creerPlateau3d: FabriquePlateau };
        if (detruit || moi !== demande) return;
        enRelief = true;
        poserPlateau(creerPlateau3d);
      } catch {
        if (!detruit && moi === demande) { enRelief = false; poserPlateau(creerPlateau2d); refuserRelief(); }
      } finally {
        bascule.disabled = false;
      }
    } else {
      enRelief = false;
      poserPlateau(creerPlateau2d);
    }
    cadre.classList.toggle("relief", enRelief);
    ecrire(bascule, enRelief ? p.plat : p.relief);
  }

  function montrer(situation: Situation, surPlateau: Situation): void {
    const nouvelle = montree?.vue !== situation.vue;
    montree = situation;
    auPlateau = surPlateau;
    if (nouvelle) {
      remplir(equipages, ...situation.vue.joueurs.map((_, siege) => decrireEquipage(situation, siege, p)));
      remplir(mots, ...decrire(situation, t, p));
    }
    composeur.recevoir(situation);
    montrerPlateau();
  }

  poserPlateau(creerPlateau2d);
  if (relief && memoire.lire("plateau") === "3d") void basculer(true);

  return {
    afficher: (situation, surPlateau = situation) => montrer(situation, surPlateau),
    animer: (evenements: Evenement[]) => plateau.animer(evenements),
    detruire() {
      detruit = true;
      plateau.detruire();
      conteneur.classList.remove("vue");
      conteneur.replaceChildren();
    },
  };
};

function decrireEquipage({ vue, regles, noms, siege: moi }: Situation, siege: number, p: TextesPlateau): HTMLElement {
  const { score, energie } = vue.joueurs[siege]!;
  return el("li", { "aria-current": siege === vue.actif && "true" },
    el("span", { class: "lecteur" }, p.equipage(noms[siege]!, score.total, energie, regles.energie_max)),
    el("span", { class: "fiche", "aria-hidden": "true" }, iconeEquipage(siege),
      el("span", { class: "entete" }, el("span", { class: "nom" }, siege === moi ? p.moi : noms[siege]!), el("span", { class: "mot-elan" }, p.elan)),
      el("span", { class: "points" }, el("b", {}, String(score.total)), ` ${p.points}`),
      el("span", { class: "elan" }, ...Array.from({ length: regles.energie_max }, (_, i) => el("i", { class: i < energie && "plein" })))));
}

const estIle = (vue: Situation["vue"], c: Case): boolean => vue.iles.some((i) => memeCase(i, c));

/** Tout ce que le plateau montre, en mots. */
function decrire({ vue, noms }: Situation, t: Textes, p: TextesPlateau): HTMLElement[] {
  const balises = (ile: Case) => vue.joueurs.flatMap((j, s) => (j.balises.some((b) => memeCase(b, ile)) ? [noms[s]!] : []));
  const liaisons = vue.joueurs.flatMap((j, s) => j.liaisons.map(([a, b]) => `${noms[s]} : ${direCase(t, a, vue.iles)} – ${direCase(t, b, vue.iles)}`));
  const liste = (lignes: string[], vide: string) => (lignes.length ? el("ul", {}, ...lignes.map((l) => el("li", {}, l))) : el("p", {}, vide));
  return [
    el("h3", {}, t.joueurs), liste(vue.joueurs.map((j, s) => `${noms[s]} : ${direCase(t, j.case, vue.iles)}`), ""),
    el("h3", {}, t.iles), liste(vue.iles.map((ile) => `${direCase(t, ile, vue.iles)} : ${balises(ile).join(", ") || t.personne}`), ""),
    el("h3", {}, p.liaisons), liste(liaisons, p.aucuneLiaison),
    el("h3", {}, t.tuilesPosees), liste(vue.tuiles.map((x) => `${direCase(t, x.case, vue.iles)} : ${direTuile(t, x.tuile, x.dir)}`), t.aucuneTuile),
    el("h3", {}, t.offre), el("p", {}, vue.offre.map((x) => (x ? t.tuiles[x] : "—")).join(", ")),
    el("h3", {}, t.sac), el("p", {}, (Object.keys(vue.sac) as Tuile[]).map((x) => `${t.tuiles[x]} : ${vue.sac[x]}`).join(", ")),
    el("p", {}, p.derniere),
  ];
}

/** Compose un coup : un vent, son sens, sa case, puis un trajet demandé au serveur étape par étape. Rien ne part avant la validation. */
class Composeur {
  readonly racine: HTMLElement;
  readonly #t: Textes;
  readonly #p: TextesPlateau;
  readonly #commandes: Commandes;
  readonly #change: () => void;
  readonly #consigne = el("p", { class: "consigne", tabindex: -1 });
  readonly #bilan = el("p", { class: "bilan" });
  /** Réponse à un geste, pour le lecteur d'écran. Le passage d'un tour à l'autre, lui, est dit par l'écran de partie. */
  readonly #reponseDite = el("p", { class: "lecteur", role: "status" });
  #geste = false;
  /** Message qui prend la place de la consigne jusqu'au geste suivant. */
  #avis = "";
  readonly #sens = el("span", { class: "lecteur", role: "status" });
  readonly #vents = el("div", { class: "vents" });
  readonly #reglages: HTMLFieldSetElement;
  readonly #listes: HTMLFieldSetElement;
  readonly #ouvrirListes: HTMLButtonElement;
  readonly #case: HTMLSelectElement;
  readonly #destination: HTMLSelectElement;
  readonly #yAller: HTMLButtonElement;
  readonly #rotations: HTMLButtonElement[];
  readonly #annuler: HTMLButtonElement;
  readonly #valider: HTMLButtonElement;

  #s: Situation | null = null;
  #place = 0;
  #dir: Dir = 0;
  #ou: Case | null = null;
  #trajet: Case[] = [];
  /** Longueur du trajet avant chaque étape choisie, pour annuler étape par étape. */
  #avant: number[] = [];
  #reponse: MessageApercu | null = null;

  constructor(t: Textes, p: TextesPlateau, commandes: Commandes, change: () => void) {
    this.#t = t;
    this.#p = p;
    this.#commandes = commandes;
    this.#change = change;
    const tourner = (de: number, signe: string, i: number) =>
      el("button", { type: "button", class: "tourner", "aria-label": p.tourner[i]!, onclick: () => this.#tourner(de) }, signe);
    this.#rotations = [tourner(5, "↺", 0), tourner(1, "↻", 1)];
    this.#case = el("select", { id: "case", onchange: () => this.#poser(this.#s!.vue.poses[Number(this.#case.value)] ?? null) });
    this.#destination = el("select", { id: "destination" });
    this.#yAller = el("button", { type: "button", id: "y-aller", onclick: () => this.#allerDansLaListe() }, p.yAller);
    this.#annuler = el("button", { type: "button", id: "annuler", onclick: () => this.#defaire() }, p.annuler);
    this.#valider = el("button", { type: "button", id: "valider", class: "principal", onclick: () => this.#jouer() });
    this.#reglages = el("fieldset", { class: "reglages" }, el("legend", { class: "lecteur" }, p.vents), this.#vents, ...this.#rotations, this.#sens);
    this.#ouvrirListes = el("button", { type: "button", id: "ouvrir-listes", "aria-expanded": "false", "aria-controls": "listes", "aria-label": p.listes, title: p.listes, onclick: () => this.#basculerListes() }, "☰");
    this.#listes = el("fieldset", { id: "listes", class: "listes", hidden: true },
      el("p", {}, el("label", { for: "case" }, t.casePose), this.#case),
      el("p", {}, el("label", { for: "destination" }, p.destination), this.#destination, this.#yAller));
    this.racine = el("section", { class: "composeur", "aria-labelledby": "votre-tour", hidden: true },
      el("h2", { id: "votre-tour", class: "lecteur" }, t.votreTour), el("div", { class: "dit" }, this.#consigne, this.#bilan), this.#reponseDite, this.#reglages, this.#listes,
      el("div", { class: "actions" }, this.#ouvrirListes, this.#annuler, this.#valider));
  }

  get #jouable(): boolean { return this.#s?.jouable ?? false; }
  get #tuile(): Tuile | null { return this.#s?.vue.offre[this.#place] ?? null; }
  get #pose() {
    return this.#ou && { place: this.#place, dir: (this.#tuile === "tourbillon" ? 0 : this.#dir) as Dir, case: this.#ou };
  }
  get preparation(): Preparation | null {
    if (!this.#jouable) return null;
    return this.#ou
      ? { pose: this.#pose, trajet: this.#trajet, possibles: this.#reponse?.atteignables.map((a) => ({ case: a.case, cout: a.cout })) ?? [], etape: "trajet" }
      : { pose: null, trajet: [], possibles: this.#s!.vue.poses.map((c) => ({ case: c, cout: 0 })), etape: "pose" };
  }

  get reperes(): Reperes {
    return { viser: this.#aViser(), coordonnees: !this.#listes.hidden };
  }
  /** Ce que le guide demande maintenant : d'abord la case du vent, puis l'île quand le vent posé est le bon. */
  #aViser(): Case | null {
    const visee = this.#jouable ? this.#s!.visee : null;
    if (!visee || this.#trajet.some((c) => memeCase(c, visee.ile))) return null;
    if (!this.#ou || !memeCase(this.#ou, visee.pose)) return this.#ou ? null : visee.pose;
    return this.#tuile === visee.tuile && this.#dir === visee.dir ? visee.ile : null;
  }
  /** Le vent conseillé et le bouton qui le tourne du bon côté sont marqués tant qu'il faut les toucher. */
  #marquer(): void {
    const visee = this.#jouable ? this.#s!.visee : null;
    const bonne = visee?.tuile === this.#tuile;
    for (const [i, choix] of [...this.#vents.children].entries()) choix.classList.toggle("a-toucher", !!visee && !bonne && this.#s!.vue.offre[i] === visee.tuile);
    const ecart = visee && bonne && !this.#trajet.length ? (visee.dir - this.#dir + 6) % 6 : 0;
    this.#rotations[0]!.classList.toggle("a-toucher", ecart > 3);
    this.#rotations[1]!.classList.toggle("a-toucher", ecart > 0 && ecart <= 3);
  }

  recevoir(s: Situation): void {
    const dedans = this.racine.contains(document.activeElement);
    const nouveau = s.seq !== this.#s?.seq;
    this.#s = s;
    this.racine.hidden = s.siege === null || s.vue.fin !== null;
    if (this.racine.hidden) return;
    if (nouveau) {
      this.#geste = false;
      this.#avis = "";
      this.#place = Math.max(0, s.vue.offre.findIndex((x) => x !== null));
      this.#ou = this.#reponse = null;
      this.#trajet = [];
      this.#avant = [];
      remplir(this.#case, el("option", { value: "" }, this.#p.choisir), ...s.vue.poses.map((c, i) => el("option", { value: i }, direCase(this.#t, c, s.vue.iles))));
      this.#montrerVents();
    }
    this.#afficher();
    // Un contrôle qui s'éteint perd le focus : le garder ici, juste avant les choix du prochain tour.
    if (dedans && !s.jouable) this.#consigne.focus();
    // Coup refusé : le choix est gardé, ses suites sont redemandées.
    else if (s.jouable && !nouveau && this.#ou) void this.#demander();
  }

  toucher(c: Case): void {
    if (!this.#jouable) return;
    if (!this.#ou) {
      if (this.#s!.vue.poses.some((x) => memeCase(x, c))) this.#poser(c);
      else this.#repondre(this.#raison(c));
    } else if (this.#reponse) {
      const vers = this.#reponse.atteignables.find((a) => memeCase(a.case, c));
      if (vers) this.#aller(vers.par);
      else this.#repondre(this.#p.consigne.loin);
    }
  }

  #repondre(texte: string): void {
    this.#avis = "";
    ecrire(this.#consigne, texte);
    ecrire(this.#reponseDite, texte);
  }
  /** Message qui ne vient pas d'un geste sur le plateau. Il est annoncé là où il est écrit en entier. */
  prevenir(texte: string): void {
    this.#avis = texte;
    if (this.#s && !this.racine.hidden) this.#afficher();
  }

  /** Pourquoi le serveur ne propose pas cette case : ce qu'on y voit, ou à défaut le tour d'avant. */
  #raison(c: Case): string {
    const { vue } = this.#s!, { refusee } = this.#p.consigne;
    return c[0] === 0 && c[1] === 0 ? refusee.port : estIle(vue, c) ? refusee.ile : vue.joueurs.some((j) => memeCase(j.case, c)) ? refusee.equipage : refusee.recente;
  }

  /** Au clavier, les listes remplacent le plateau ; elles restent ouvertes d'un tour à l'autre. */
  #basculerListes(): void {
    this.#listes.hidden = !this.#listes.hidden;
    this.#ouvrirListes.ariaExpanded = String(!this.#listes.hidden);
    this.#change();
    if (!this.#listes.hidden) this.#case.focus();
  }

  // --- Choix ---

  #montrerVents(): void {
    remplir(this.#vents, ...this.#s!.vue.offre.map((tuile, place) => el("label", { class: !tuile && "vide" },
      el("input", { type: "radio", name: "tuile", value: place, checked: place === this.#place, disabled: !tuile, onchange: () => { this.#place = place; this.#regler(); } }),
      tuile && iconeTuile(tuile, this.#dir), el("span", {}, tuile ? this.#p.nomCourt[tuile] ?? this.#t.tuiles[tuile] : "—"))));
  }

  #tourner(de: number): void {
    this.#dir = ((this.#dir + de) % 6) as Dir;
    for (const [i, icone] of [...this.#vents.children].entries()) {
      const tuile = this.#s!.vue.offre[i];
      if (tuile) icone.querySelector("svg")!.replaceWith(iconeTuile(tuile, this.#dir));
    }
    ecrire(this.#sens, direTuile(this.#t, this.#tuile!, this.#dir));
    this.#regler();
  }

  /** Le vent a changé : le trajet déjà choisi est gardé s'il reste permis. */
  #regler(): void {
    this.#avis = "";
    if (this.#ou) void this.#demander(true);
    else this.#afficher();
  }

  #poser(c: Case | null): void {
    this.#geste = true;
    this.#avis = "";
    this.#ou = c;
    this.#reponse = null;
    this.#trajet = [];
    this.#avant = [];
    if (c) void this.#demander();
    else this.#afficher();
  }

  #aller(par: Case[]): void {
    this.#avant.push(this.#trajet.length);
    this.#trajet = [...this.#trajet, ...par];
    void this.#demander();
  }

  #allerDansLaListe(): void {
    const vers = this.#reponse?.atteignables[Number(this.#destination.value)];
    if (!vers) return;
    this.#aller(vers.par);
    this.#consigne.focus();
  }

  #defaire(): void {
    const longueur = this.#avant.pop();
    if (longueur === undefined) this.#poser(null);
    else {
      this.#trajet = this.#trajet.slice(0, longueur);
      void this.#demander();
    }
    if (this.#annuler.disabled) this.#consigne.focus();
  }

  #jouer(): void {
    if (!this.#reponse || !this.#pose) return;
    this.#commandes.jouer({ pose: this.#pose, trajet: this.#trajet });
  }

  // --- Suites, demandées au serveur ---

  async #demander(raccourcir = false): Promise<void> {
    this.#reponse = null;
    this.#afficher();
    const { seq } = this.#s!;
    const reponse = await this.#commandes.apercu(this.#pose!, this.#trajet);
    if (!reponse || seq !== this.#s!.seq || !this.#ou) return;
    if (reponse.type === "refus") {
      if (raccourcir && reponse.motif && this.#trajet.length) return this.#poser(this.#ou);
      return this.#repondre(direRefus(this.#t, reponse.code, reponse.motif));
    }
    this.#reponse = reponse;
    this.#afficher();
  }

  #afficher(): void {
    const s = this.#s!, p = this.#p, r = this.#reponse, jouable = this.#jouable;
    const moi = s.vue.joueurs[s.siege!]!;
    this.racine.dataset.actif = String(jouable);
    this.#reglages.disabled = this.#listes.disabled = !jouable;
    for (const b of this.#rotations) b.disabled = this.#tuile === "tourbillon";
    this.#annuler.disabled = !jouable || !this.#ou;
    this.#valider.disabled = !jouable || !r;
    const part = this.#trajet.length > 0;
    ecrire(this.#valider, part ? p.partir : p.rester(s.regles.gain_conserver));
    if (!jouable) {
      ecrire(this.#consigne, s.attente ?? "");
      ecrire(this.#bilan, "");
    } else if (!this.#ou) {
      ecrire(this.#consigne, p.consigne.pose);
      ecrire(this.#bilan, "");
    } else if (r) {
      const issue = r.atteignables.length > 0;
      ecrire(this.#consigne, part ? (issue ? p.consigne.suite : p.consigne.arrete) : issue ? p.consigne.depart : p.consigne.bloque);
      ecrire(this.#bilan, part ? p.bilan(r.cout, r.reste, r.score.total, r.score.total - moi.score.total) : "");
    }
    if (this.#avis) ecrire(this.#consigne, this.#avis);
    ecrire(this.#reponseDite, jouable && this.#geste ? `${this.#consigne.textContent} ${this.#bilan.textContent}`.trim() : "");
    this.#case.value = this.#ou ? String(s.vue.poses.findIndex((c) => memeCase(c, this.#ou!))) : "";
    const choix = (r?.atteignables ?? []).map((a, i) => ({ a, i, ile: estIle(s.vue, a.case) })).sort((x, y) => Number(y.ile) - Number(x.ile) || x.a.cout - y.a.cout);
    remplir(this.#destination, ...choix.map(({ a, i }) => el("option", { value: i }, p.option(direCase(this.#t, a.case, s.vue.iles), a.cout))));
    this.#destination.disabled = this.#yAller.disabled = !choix.length;
    this.#marquer();
    this.#change();
  }
}
