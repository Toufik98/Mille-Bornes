/** Ce que toute vue du plateau doit savoir faire, et le nom des îles, commun à toutes. */
import { type Case, type Coup, type Dir, type Evenement, memeCase, type Pose, type Regles, type Tuile, type Vue } from "./contrat.ts";
import type { ReponseApercu } from "./liaison.ts";
import type { Textes } from "./textes.ts";

/** Lettre de chaque île, dans l'ordre de `iles` : A est la plus haute, puis de gauche à droite et de haut en bas. Le Port n'en a pas. */
export function lettresDesIles(iles: Case[]): string[] {
  const ordre = [...iles].sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  return iles.map((ile) => String.fromCharCode(65 + ordre.indexOf(ile)));
}
/** Lettre de l'île posée sur cette case, ou null si ce n'est pas une île. */
export const lettreDe = (iles: Case[], c: Case): string | null => lettresDesIles(iles)[iles.findIndex((ile) => memeCase(ile, c))] ?? null;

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
  /** Coup que le guide conseille : le composeur en tire la case à viser. Absent hors de la partie guidée. */
  visee?: Visee | null;
}

/** Coup conseillé : quel vent, dans quel sens, sur quelle case, pour aller à quelle île. */
export interface Visee { tuile: Tuile; dir: Dir; pose: Case; ile: Case }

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
