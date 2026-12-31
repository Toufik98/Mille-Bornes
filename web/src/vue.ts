/** Ce que toute vue du plateau doit savoir faire : texte aujourd'hui, 2D puis 3D ensuite. */
import type { Case, Coup, Evenement, Pose, Regles, Vue } from "./contrat.ts";
import type { ReponseApercu } from "./liaison.ts";
import type { Textes } from "./textes.ts";

export interface Situation {
  seq: number;
  vue: Vue;
  regles: Regles;
  /** Siège de la personne, ou null dans une relecture. */
  siege: number | null;
  /** Noms affichés, par siège. */
  noms: string[];
  /** La personne peut composer un coup : c'est son tour et rien n'est en attente. */
  jouable: boolean;
}

export interface Commandes {
  jouer(coup: Coup): void;
  /** Suites possibles d'un coup en préparation ; null si une demande plus récente a pris la place. */
  apercu(pose: Pose, trajet: Case[]): Promise<ReponseApercu | null>;
}

export interface VuePlateau {
  /** Montre cette situation, sans animation. Appelée aussi quand seul `jouable` change. */
  afficher(situation: Situation): void;
  /** Montre ce qui vient de changer. Appelée juste après `afficher`. */
  animer(evenements: Evenement[]): void;
  /** Retire tout et arrête tout. */
  detruire(): void;
}

export type FabriqueVue = (conteneur: HTMLElement, textes: Textes, commandes: Commandes) => VuePlateau;
