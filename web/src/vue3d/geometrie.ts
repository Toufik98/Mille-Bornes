/** Où tombe chaque chose sur le plateau. Rayon d'une case : 1, pointe au nord ; est = +x, sud = +z. */
import { type Case, memeCase } from "../contrat.ts";

/** Forme du plateau (docs/api.md), la même pour toutes les cartes. */
const RAYON = 3;
export const PORT: Case = [0, 0];
export const CASES: Case[] = [];
for (let r = -RAYON; r <= RAYON; r++) for (let q = -RAYON; q <= RAYON; q++) if (Math.abs(q + r) <= RAYON) CASES.push([q, r]);

export type Point = [x: number, y: number, z: number];
export const centre = ([q, r]: Case): [x: number, z: number] => [Math.sqrt(3) * (q + r / 2), 1.5 * r];
export const estPort = (c: Case) => memeCase(c, PORT);
export const estIle = (c: Case, iles: Case[]) => iles.some((i) => memeCase(i, c));

export const HAUT = { ile: 0.62, balise: 0.4, port: 0.34, ciel: 0.08 };
/** Hauteur où se tient un équipage. */
export const sol = (c: Case, iles: Case[]) => (estPort(c) ? HAUT.port : estIle(c, iles) ? HAUT.ile : HAUT.ciel);

/** Hauteur qui compte pour viser : les bords d'une île sont plus bas que son sommet. */
export const dessusDe = (c: Case, iles: Case[]) => Math.min(sol(c, iles), HAUT.balise + 0.1);

/** Angle d'une direction du jeu (0 = est, puis dans le sens des aiguilles d'une montre vu de dessus). */
export const angle = (dir: number) => (dir * Math.PI) / 3;

/** Colonne de l'île qui porte la balise de chaque siège : nord-ouest, nord-est, sud-est, sud-ouest, comme à plat. */
export const COLONNES = [4, 5, 1, 2];
/** Balise d'un siège sur une île : toujours la même colonne. */
export function lieuBalise(c: Case, siege: number): [x: number, z: number] {
  const [x, z] = centre(c), a = angle(COLONNES[siege]!);
  return [x + 0.66 * Math.cos(a), z + 0.66 * Math.sin(a)];
}

/** Lettre d'une île : la colonne ouest, qui ne porte jamais de balise. */
export function lieuLettre(c: Case): Point {
  const [x, z] = centre(c);
  return [x - 0.62, HAUT.balise, z];
}

/** Place d'un équipage. À plusieurs, chaque siège a son coin ; seul sur un vent, il se tient à l'arrière de la flèche. */
export function lieuPion(c: Case, siege: number, seul: boolean, vent: number | null): [x: number, z: number, taille: number] {
  const [x, z] = centre(c);
  if (!seul) { const a = Math.PI / 4 + (siege * Math.PI) / 2; return [x + 0.47 * Math.cos(a), z + 0.47 * Math.sin(a), 0.72]; }
  if (vent === null) return [x, z, 1];
  return [x - 0.4 * Math.cos(vent), z - 0.4 * Math.sin(vent), 1];
}
