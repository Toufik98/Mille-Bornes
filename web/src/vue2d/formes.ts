/** Formes du plateau, toutes générées ici. Unité : le rayon d'une case vaut 10. */
import type { Case, Dir, Tuile } from "../contrat.ts";

const SVG = "http://www.w3.org/2000/svg";
type Attributs = Record<string, string | number | false>;

export function svg<K extends keyof SVGElementTagNameMap>(nom: K, attributs: Attributs = {}, ...enfants: (Node | false)[]): SVGElementTagNameMap[K] {
  const noeud = document.createElementNS(SVG, nom);
  for (const [cle, valeur] of Object.entries(attributs)) if (valeur !== false) noeud.setAttribute(cle, String(valeur));
  noeud.append(...enfants.filter((e) => e !== false));
  return noeud;
}

export type Point = [x: number, y: number];
const COTE = Math.sqrt(3) * 10;
export const centre = ([q, r]: Case): Point => [COTE * (q + r / 2), 15 * r];
export const place = ([x, y]: Point): string => `translate(${n(x)} ${n(y)})`;
export const n = (x: number): number => Math.round(x * 100) / 100;
const polaire = (rayon: number, degres: number): Point => [rayon * Math.cos((degres * Math.PI) / 180), rayon * Math.sin((degres * Math.PI) / 180)];
const trace = (points: Point[]): string => `M${points.map((p) => p.map(n).join(" ")).join("L")}Z`;

/** Hexagone pointe en haut. */
export const hexagone = (rayon: number, [x, y]: Point = [0, 0]): string =>
  trace([30, 90, 150, 210, 270, 330].map((a) => { const [dx, dy] = polaire(rayon, a); return [x + dx, y + dy] as Point; }));

/** Quatre silhouettes, une par siège : elles se distinguent sans la couleur. */
const SILHOUETTES = [
  "M-4.6 0A4.6 4.6 0 1 1 4.6 0 4.6 4.6 0 1 1-4.6 0ZM-1.5 0A1.5 1.5 0 1 0 1.5 0 1.5 1.5 0 1 0-1.5 0Z",
  "M-3.9-3.9H3.9V3.9H-3.9Z",
  "M0-4.9 4.8 3.8H-4.8Z",
  "M0-5.4 1.7-1.7 5.4 0 1.7 1.7 0 5.4-1.7 1.7-5.4 0-1.7-1.7Z",
];
export const silhouette = (siege: number, classe: string): SVGPathElement =>
  svg("path", { class: `${classe} siege-${siege % SILHOUETTES.length}`, d: SILHOUETTES[siege % SILHOUETTES.length]! });

const fleche = (classe = "signe"): SVGPathElement =>
  svg("path", { class: classe, d: "M-6.2-1.5H.8V-4.4L6.4 0 .8 4.4V1.5H-6.2Z" });
const tourner = (degres: number, ...enfants: Node[]): SVGGElement => svg("g", { transform: `rotate(${degres})` }, ...enfants);

/** Le vent d'une tuile, sombre sur clair : une flèche, une fourche à deux pointes, ou six pales. */
export function signe(tuile: Tuile, dir: Dir): SVGGElement {
  if (tuile === "brise") return tourner(dir * 60, fleche());
  if (tuile === "fourche") {
    const dent = (a: number) => tourner(a, svg("path", { class: "signe", d: "M-.4-1.2H3.1V-3.5L7.3 0 3.1 3.5V1.2H-.4Z" }));
    return tourner(dir * 60, dent(0), dent(60), tourner(30, svg("path", { class: "signe", d: "M-6.3-1.2H.9V1.2H-6.3Z" })));
  }
  return svg("g", {}, ...[0, 60, 120, 180, 240, 300].map((a) => tourner(a, svg("path", { class: "signe", d: "M1.5-.4 4.4-2.1 7.2-.3 4.5.5Z" }))));
}

export const dalle = (tuile: Tuile, dir: Dir): SVGGElement =>
  svg("g", { class: `dalle ${tuile}` }, svg("path", { class: "socle", d: hexagone(9.1) }), signe(tuile, dir));

/** Écueil vu de dessus : sept colonnes de basalte coiffées de lichen. */
export const colonne = (i: number): Point => polaire(5.35, i * 60);
export function ecueil(): SVGGElement {
  const fut = (p: Point, teinte: string) => svg("path", { class: `lichen ${teinte}`, d: hexagone(2.85, p) });
  return svg("g", { class: "ecueil" },
    ...[0, 1, 2, 3, 4, 5].map((i) => svg("path", { class: "basalte", d: hexagone(3.6, [colonne(i)[0], colonne(i)[1] + 1.1]) })),
    ...[0, 1, 2, 3, 4, 5].map((i) => svg("path", { class: "basalte", d: hexagone(3.3, colonne(i)) })),
    ...[0, 1, 2, 3, 4, 5].map((i) => fut(colonne(i), i % 2 ? "clair" : "sombre")), fut([0, 0], "haut"));
}
/** Le Port se reconnaît sans sa couleur : un quai bordé de clair, six bornes aux angles et une ancre. */
export const port = (): SVGGElement => svg("g", { class: "port" },
  svg("path", { class: "basalte", d: hexagone(9.8) }), svg("path", { class: "bord", d: hexagone(9.2) }), svg("path", { class: "quai", d: hexagone(7.9) }),
  svg("path", { class: "ancre", d: "M0-2.9V4.6M-2-1.1H2M-3.9 1A3.9 3.9 0 0 0 3.9 1M0-2.9A1.1 1.1 0 1 1 .01-2.9" }),
  ...[30, 90, 150, 210, 270, 330].map((a) => svg("circle", { class: "bollard", cx: n(polaire(8.2, a)[0]), cy: n(polaire(8.2, a)[1]), r: 1.4 })));

/** Colonne de l'écueil où chaque siège laisse sa balise. */
export const COLONNES = [4, 5, 1, 2];

const image = (classe: string, ...enfants: Node[]): SVGSVGElement =>
  svg("svg", { class: classe, viewBox: "-10 -10 20 20", "aria-hidden": "true", focusable: "false" }, ...enfants);
export const iconeTuile = (tuile: Tuile, dir: Dir): SVGSVGElement => image("icone-tuile", dalle(tuile, dir));
export const iconeIle = (): SVGSVGElement => image("icone-tuile", ecueil());
export const iconeEquipage = (siege: number): SVGSVGElement => {
  const dessin = image("icone-equipage", silhouette(siege, "pion"));
  dessin.setAttribute("viewBox", "-6 -6 12 12");
  return dessin;
};
