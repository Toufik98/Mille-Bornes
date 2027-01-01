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
/** Repères à ajouter au plateau, même quand ce n'est pas le tour de la personne. Les lettres des îles, elles, sont toujours écrites. */
export interface Reperes {
  /** Case que le guide demande de toucher maintenant, à mettre en évidence ; null sans conseil précis. */
  viser: Case | null;
  /** Écrire les coordonnées sur les cases de ciel : vrai quand la liste des cases est ouverte. */
  coordonnees: boolean;
}
export interface Plateau {
  /** Montre cet état, sans animation. Appelée souvent : ne refaire que ce qui change. */
  montrer(situation: Situation, preparation: Preparation | null, reperes: Reperes): void;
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
