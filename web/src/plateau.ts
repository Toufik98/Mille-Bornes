import type { Case, Evenement, Pose } from "./contrat.ts";
import type { Situation } from "./vue.ts";

/** Coup en cours de composition. */
export interface Preparation {
  pose: Pose | null;
  trajet: Case[];
  /** Cases à proposer au toucher, avec le coût pour y aller ; vide tant que le serveur n'a pas répondu. */
  possibles: { case: Case; cout: number }[];
  /** Ce qu'un toucher désigne : la case où poser la tuile, ou la suite du trajet. */
  etape: "pose" | "trajet";
}
export interface Plateau {
  /** Montre cet état, sans animation. Appelée souvent : ne refaire que ce qui change. */
  montrer(situation: Situation, preparation: Preparation | null): void;
  /** Anime ce qui vient de changer, juste après `montrer`. Un appel à montrer avec un autre seq coupe court ;
   *  avec le même seq, l'animation continue et la préparation s'affiche par-dessus. */
  animer(evenements: Evenement[]): void;
  detruire(): void;
}
export interface Gestes {
  toucher(c: Case): void;
  /** La vue ne peut plus dessiner (contexte 3D perdu, WebGL absent) : revenir à la 2D tout de suite. */
  abandonner(): void;
}
export type FabriquePlateau = (conteneur: HTMLElement, langue: "fr" | "en", gestes: Gestes) => Plateau;
