/** Formes générées : triangles à facettes, une couleur par sommet. Aucun moteur 3D ici. */
import type { Case, Tuile } from "../contrat.ts";
import { angle, CASES, centre, COLONNES, estIle, estPort, HAUT, type Point } from "./geometrie.ts";

export interface Forme { sommets: number[]; normales: number[]; couleurs: number[] }
type Plan = [x: number, z: number];

/** Mêmes formes et mêmes couleurs, par siège, que le plateau à plat (style.css et vue2d/). */
export const EQUIPAGES = ["#ffc928", "#ffffff", "#4d80ff", "#e86fc0"];
export const SOMBRE = "#1b2026";
const BASALTE = "#232a33", BASALTE_CLAIR = "#39434f", LICHEN = "#a9bb58", LICHEN_SOMBRE = "#869a49";
const QUAI = "#4b5a68", QUAI_BORD = "#a9b8bf", CADRE = "#8ba4ae", DALLE = "#dbe7e4", DALLE_LIBRE = "#8ed3ce", DALLE_BORD = "#8ea8ab", SIGNE = "#173440";
/** Blanc pur : prend la teinte donnée à chaque exemplaire. Le sombre, lui, reste sombre. */
const TEINTE = "#ffffff";

const rvb = (hex: string): Point => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as Point;

class Pile implements Forme {
  sommets: number[] = [];
  normales: number[] = [];
  couleurs: number[] = [];

  tri(a: Point, b: Point, c: Point, couleur: string): void {
    const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], [vx, vy, vz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n: Point = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx], l = Math.hypot(...n) || 1;
    for (const p of [a, b, c]) {
      this.sommets.push(...p);
      this.normales.push(n[0] / l, n[1] / l, n[2] / l);
      this.couleurs.push(...rvb(couleur));
    }
  }
  quad(a: Point, b: Point, c: Point, d: Point, couleur: string): void { this.tri(a, b, c, couleur); this.tri(a, c, d, couleur); }

  /** Empile des anneaux de même nombre de points, de bas en haut. Un anneau réduit à un point ferme la forme. */
  tour(etages: [contour: Plan[], y: number][], couleur: string): void {
    for (let j = 0; j + 1 < etages.length; j++) {
      const [bas, y0] = etages[j]!, [haut, y1] = etages[j + 1]!;
      bas.forEach((_, i) => {
        const k = (i + 1) % bas.length, en = ([x, z]: Plan, y: number): Point => [x, y, z];
        const [a, b, c, d] = [en(haut[i]!, y1), en(haut[k]!, y1), en(bas[k]!, y0), en(bas[i]!, y0)];
        if (Math.hypot(a[0] - b[0], a[2] - b[2]) > 1e-6) this.tri(a, b, c, couleur);
        if (Math.hypot(c[0] - d[0], c[2] - d[2]) > 1e-6) this.tri(a, c, d, couleur);
      });
    }
  }
  /** Colonne fermée au-dessus ; le bas n'est jamais vu. */
  colonne(contour: Plan[], [x, z]: Plan, y0: number, y1: number, dessus: string, cote: string, pied = 1): void {
    const bas = contour.map(([a, b]): Plan => [x + (a - x) * pied, z + (b - z) * pied]);
    this.tour([[bas, y0], [contour, y1]], cote);
    this.tour([[contour, y1], [contour.map((): Plan => [x, z]), y1]], dessus);
  }
  /** Bande plate autour d'une case, avec son bord extérieur. */
  cadre(dehors: number, dedans: number, y0: number, y1: number, couleur: string, [x, z]: Plan = [0, 0]): void {
    const a = polygone(6, dehors, x, z), b = polygone(6, dedans, x, z);
    this.tour([[a, y0], [a, y1], [b, y1]], couleur);
  }
}

/** Sommets dans le sens des angles croissants ; une case a ses pointes au nord et au sud. */
function polygone(faces: number, rayon: number, x = 0, z = 0, depart = Math.PI / 6): Plan[] {
  return Array.from({ length: faces }, (_, i) => {
    const a = depart + (i / faces) * 2 * Math.PI;
    return [x + rayon * Math.cos(a), z + rayon * Math.sin(a)];
  });
}

/** Îles, Port et cadres du ciel : tout ce qui ne bouge pas de la partie. */
export function terrain(iles: Case[]): Forme {
  const pile = new Pile();
  let graine = 7;
  const hasard = () => { graine = (graine * 48271) % 2147483647; return graine / 2147483647; };
  for (const c of CASES) {
    const [x, z] = centre(c);
    if (estIle(c, iles)) {
      pile.colonne(polygone(6, 0.4, x, z), [x, z], -1.7, HAUT.ile, LICHEN, BASALTE_CLAIR, 0.45);
      for (let d = 0; d < 6; d++) {
        const cx = x + 0.55 * Math.cos(angle(d)), cz = z + 0.55 * Math.sin(angle(d));
        // Les colonnes qui portent les balises ont toutes la même hauteur.
        const haut = COLONNES.includes(d) ? HAUT.balise : 0.2 + 0.25 * hasard();
        pile.colonne(polygone(6, 0.315, cx, cz), [cx, cz], -0.5 - 0.8 * hasard(), haut, hasard() < 0.4 ? LICHEN_SOMBRE : LICHEN, d % 2 ? BASALTE : BASALTE_CLAIR, 0.6);
      }
    } else if (estPort(c)) {
      pile.colonne(polygone(6, 0.98), [0, 0], 0, HAUT.port, QUAI_BORD, QUAI_BORD);
      pile.colonne(polygone(6, 0.9), [0, 0], HAUT.port, HAUT.port + 0.01, QUAI, QUAI);
      pile.colonne(polygone(6, 0.8), [0, 0], -1.2, 0, BASALTE, BASALTE, 0.4);
      for (const [px, pz] of polygone(6, 0.88)) pile.colonne(polygone(6, 0.1, px, pz), [px, pz], HAUT.port, HAUT.port + 0.22, QUAI_BORD, QUAI_BORD);
    } else pile.cadre(0.95, 0.87, -0.04, 0.02, CADRE, [x, z]);
  }
  return pile;
}

/** Une tuile : dalle claire, grand signe sombre. La direction 0 souffle vers l'est. */
export function tuile(genre: Tuile): Forme {
  const pile = new Pile();
  pile.colonne(polygone(6, 0.86), [0, 0], -0.06, HAUT.ciel, genre === "tourbillon" ? DALLE_LIBRE : DALLE, DALLE_BORD);
  const en = ([x, z]: Plan, a: number): Point => [x * Math.cos(a) - z * Math.sin(a), HAUT.ciel + 0.02, x * Math.sin(a) + z * Math.cos(a)];
  const barre = (a: number, de: number, a_: number, large: number) =>
    pile.quad(en([de, large], a), en([a_, large], a), en([a_, -large], a), en([de, -large], a), SIGNE);
  const fleche = (a: number, de: number, bout: number, large: number, tete: number) => {
    barre(a, de, bout - tete, large);
    pile.tri(en([bout - tete, tete * 0.95], a), en([bout, 0], a), en([bout - tete, -tete * 0.95], a), SIGNE);
  };
  if (genre === "brise") fleche(0, -0.58, 0.7, 0.15, 0.46);
  if (genre === "fourche") {
    barre(angle(0.5), -0.62, 0.06, 0.085);
    for (const d of [0, 1]) fleche(angle(d), -0.04, 0.8, 0.085, 0.29);
  }
  if (genre === "tourbillon") for (let d = 0; d < 6; d++) {
    const a = angle(d);
    pile.tri(en([0.16, 0.02], a - 0.75), en([0.7, 0], a), en([0.4, 0], a - 0.55), SIGNE);
    pile.tri(en([0.16, 0.02], a - 0.75), en([0.42, 0], a + 0.02), en([0.7, 0], a), SIGNE);
  }
  return pile;
}

/** Empreinte au sol d'un équipage. */
function empreinte(siege: number, marge = 0): Plan[] {
  const m = 0.46 + marge;
  if (siege === 0) return polygone(14, m, 0, 0, 0);
  if (siege === 1) return polygone(4, 0.52 + marge * 1.4, 0, 0, Math.PI / 4);
  if (siege === 2) return polygone(3, 0.6 + marge * 2, 0, 0.08, Math.PI / 6);
  const pointe = polygone(4, 0.6 + marge * 1.6, 0, 0, 0), creux = polygone(4, 0.27 + marge, 0, 0, Math.PI / 4);
  return pointe.flatMap((p, i) => [p, creux[i]!]);
}
/** Toupie, cube, pyramide, losange aux côtés creusés : quatre contours différents de dessus comme de côté, sur un socle sombre. */
export function equipage(siege: number): Forme {
  const pile = new Pile(), pied = empreinte(siege), couleur = EQUIPAGES[siege]!;
  const fois = (k: number) => pied.map(([x, z]): Plan => [x * k, z * k]);
  pile.colonne(empreinte(siege, 0.07), [0, 0], 0, 0.06, SOMBRE, SOMBRE);
  if (siege === 0) {
    pile.tour([[fois(0.15), 0.06], [fois(1), 0.42], [fois(1), 0.54], [fois(0.28), 0.68]], couleur);
    pile.tour([[fois(0.24), 0.66], [fois(0.2), 1], [fois(0), 1]], SOMBRE);
  }
  if (siege === 1) pile.tour([[fois(1), 0.06], [fois(1), 0.72], [fois(0.86), 0.8], [fois(0), 0.8]], couleur);
  if (siege === 2) pile.tour([[fois(1), 0.06], [fois(0), 1.05]], couleur);
  if (siege === 3) pile.tour([[fois(0.2), 0.06], [fois(1), 0.6], [fois(0), 1.25]], couleur);
  return pile;
}

/** Bande de longueur 1 vers l'est, bordée de sombre : liaisons et trajet. */
export function bande(large: number): Forme {
  const pile = new Pile();
  const rect = (l: number): Plan[] => [[1, l], [0, l], [0, -l], [1, -l]];
  pile.colonne(rect(large), [0.5, 0], 0, 0.04, SOMBRE, SOMBRE);
  pile.colonne(rect(large * 0.55), [0.5, 0], 0.04, 0.07, TEINTE, TEINTE);
  return pile;
}
export function pastille(): Forme {
  const pile = new Pile();
  pile.colonne(polygone(12, 0.2), [0, 0], 0, 0.05, SOMBRE, SOMBRE);
  pile.colonne(polygone(12, 0.13), [0, 0], 0.05, 0.08, TEINTE, TEINTE);
  return pile;
}
/** Contour d'une case : fin pour proposer, large pour ce qui est choisi. */
export function contour(large: boolean): Forme {
  const pile = new Pile(), dedans = large ? 0.78 : 0.86;
  pile.cadre(1, dedans - 0.05, 0, 0.05, SOMBRE);
  pile.cadre(0.96, dedans, 0.05, 0.08, TEINTE);
  return pile;
}
/** Socle clair sous l'équipage dont c'est le tour. */
export function socle(): Forme {
  const pile = new Pile();
  pile.colonne(polygone(20, 0.74), [0, 0], 0, 0.02, SOMBRE, SOMBRE);
  pile.colonne(polygone(20, 0.68), [0, 0], 0.02, 0.03, TEINTE, TEINTE);
  return pile;
}
/** Case à viser : six pointes tournées vers le centre, aux sommets, là où il n'y a ni balise ni lettre. */
export function cible(): Forme {
  const pile = new Pile();
  for (let i = 0; i < 6; i++) {
    const a = angle(i + 0.5);
    const pointe = (dehors: number, dedans: number, large: number, y: number, couleur: string) => {
      const en = (r: number, l: number): Point => [r * Math.cos(a) - l * Math.sin(a), y, r * Math.sin(a) + l * Math.cos(a)];
      pile.tri(en(dehors, large), en(dehors, -large), en(dedans, 0), couleur);
    };
    pointe(1.16, 0.5, 0.32, 0, SOMBRE);
    pointe(1.09, 0.64, 0.2, 0.02, TEINTE);
  }
  return pile;
}
