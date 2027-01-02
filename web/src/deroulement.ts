/** L'état que tout l'écran raconte, et le moment où il change. Une seule horloge pour la ligne du haut, le panneau, la leçon,
 *  les scores, le journal et l'annonce : ils restent à l'état d'avant tant que le plateau joue un coup, puis avancent ensemble. */
import type { Evenement, MessageEtat } from "./contrat.ts";

/** Temps laissé à un coup pour être vu sur le plateau. */
export const dureeDuCoup = (evenements: Evenement[]): number =>
  evenements.reduce((ms, e) => ms + (e.type === "pas" ? 280 : e.type === "balise" ? 250 : 0), 300);

export interface Scene {
  /** Le plateau, et lui seul, joue ce coup. */
  jouer(coup: MessageEtat): void;
  /** Tout l'écran passe à l'état `montre`. `coup` : celui qui vient de finir, ou null si personne n'a joué. */
  raconter(coup: MessageEtat | null): void;
}

export class Deroulement {
  #montre: MessageEtat | null = null;
  #enCours: MessageEtat | null = null;
  #file: MessageEtat[] = [];
  #minuterie: ReturnType<typeof setTimeout> | undefined;
  readonly #scene: Scene;
  readonly #sansAttendre: () => boolean;

  /** `sansAttendre` : vrai quand personne ne regarde de mouvement (mouvement réduit, onglet caché). */
  constructor(scene: Scene, sansAttendre: () => boolean) {
    this.#scene = scene;
    this.#sansAttendre = sansAttendre;
  }

  /** État raconté par tout l'écran. */
  get montre(): MessageEtat | null { return this.#montre; }
  /** Coup que le plateau joue en ce moment ; null quand l'écran est à jour. */
  get enCours(): MessageEtat | null { return this.#enCours; }

  recevoir(message: MessageEtat): void {
    const dernier = this.#file.at(-1) ?? this.#enCours ?? this.#montre;
    if (dernier?.seq === message.seq) {
      // Une présence ou la tenue d'un siège a changé : le coup qui a mené là reste le même.
      const suite = { ...message, origine: dernier.origine, evenements: dernier.evenements };
      if (this.#file.length) this.#file[this.#file.length - 1] = suite;
      else if (this.#enCours) this.#enCours = suite;
      else {
        this.#montre = suite;
        this.#scene.raconter(null);
      }
    } else if (dernier && message.origine !== null && message.seq === dernier.seq + 1) {
      this.#file.push(message);
      if (!this.#enCours) this.#avancer();
    } else {
      // Première ouverture ou retour après une coupure : rien à rejouer, l'écran est à jour tout de suite.
      this.fermer();
      this.#montre = message;
      this.#scene.raconter(null);
    }
  }

  /** Fin immédiate de tout ce qui se joue : l'onglet se cache, ou l'écran se ferme sur un état à jour. */
  presser(): void {
    while (this.#enCours) this.#finir();
  }

  /** Oublie ce qui restait à jouer. */
  fermer(): void {
    clearTimeout(this.#minuterie);
    this.#file = [];
    this.#enCours = null;
  }

  #avancer(): void {
    while (!this.#enCours && this.#file.length) {
      this.#enCours = this.#file.shift()!;
      this.#scene.jouer(this.#enCours);
      if (this.#sansAttendre()) this.#clore();
      else this.#minuterie = setTimeout(() => this.#finir(), dureeDuCoup(this.#enCours.evenements));
    }
  }

  #finir(): void {
    clearTimeout(this.#minuterie);
    this.#clore();
    this.#avancer();
  }

  #clore(): void {
    const coup = this.#enCours!;
    this.#montre = coup;
    this.#enCours = null;
    this.#scene.raconter(coup);
  }
}
