/** Plateau du premier écran : un coup d'exemple, joué une fois à l'ouverture, sans aucun nombre des règles. */
import type { Evenement, Langue, Vue } from "./contrat.ts";
import type { Plateau } from "./plateau.ts";
import { creerPlateau2d } from "./vue2d/index.ts";

const VUE: Vue = {
  numero: 4, actif: 0, carte: 1, poses: [], offre: [], sac: { brise: 0, fourche: 0, tourbillon: 0 }, fin: null,
  iles: [[3, 0], [1, 2], [-1, 3], [-2, 2], [-3, 0], [-1, -2], [1, -3], [2, -2]],
  tuiles: [{ case: [1, 0], tuile: "brise", dir: 0 }, { case: [1, -1], tuile: "brise", dir: 5 }, { case: [2, 1], tuile: "brise", dir: 2 }, { case: [-1, 1], tuile: "fourche", dir: 2 }, { case: [-1, -1], tuile: "tourbillon", dir: 0 }],
  joueurs: [
    { equipage: "", automate: false, case: [1, 2], energie: 0, balises: [[0, 0], [3, 0], [1, 2]], liaisons: [[[0, 0], [3, 0]], [[3, 0], [1, 2]]], score: { balises: 6, liaisons: 6, total: 12 } },
    { equipage: "", automate: false, case: [2, -2], energie: 0, balises: [[0, 0], [2, -2]], liaisons: [[[0, 0], [2, -2]]], score: { balises: 3, liaisons: 4, total: 7 } },
  ],
};
const EVENEMENTS: Evenement[] = [
  { type: "tuile_posee", case: [2, 1], tuile: "brise", dir: 2, remplacee: null },
  { type: "pas", siege: 0, de: [3, 0], vers: [2, 1], cout: 1, energie: 0 },
  { type: "pas", siege: 0, de: [2, 1], vers: [1, 2], cout: 0, energie: 0 },
  { type: "balise", siege: 0, case: [1, 2], points: 0 },
  { type: "liaison", siege: 0, a: [3, 0], b: [1, 2] },
];

export function montrerExemple(conteneur: HTMLElement, langue: Langue): Plateau {
  const plateau = creerPlateau2d(conteneur, langue, { toucher() {}, abandonner() {} });
  plateau.montrer({ seq: 3, vue: VUE, siege: null, noms: [], jouable: false,
    regles: { version: 0, tours_par_joueur: 0, energies: [], energie_max: 0, gain_conserver: 0, points_balise: 0, points_presence: 0, points_ile: 0, beneficiaire: "presents" } }, null, { viser: null, coordonnees: false });
  plateau.animer(EVENEMENTS);
  return plateau;
}
