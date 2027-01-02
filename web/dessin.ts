/** Dessins de la page Règles, faits à la construction avec les formes du jeu. Aucun script n'est nécessaire pour les voir. */
import type { Case, Dir, Tuile } from "./src/contrat.ts";
import { centre, colonne, COLONNES, dalle, ecueil, hexagone, iconeTuile, n, place, port, silhouette, svg } from "./src/vue2d/formes.ts";

/** Ce que les formes demandent au navigateur : créer un élément, lui donner des attributs et des enfants. */
class Element {
  readonly #nom: string;
  readonly #attributs = new Map<string, string>();
  #contenu = "";
  constructor(nom: string) { this.#nom = nom; }
  setAttribute(cle: string, valeur: string) { this.#attributs.set(cle, valeur); }
  append(...enfants: unknown[]) { this.#contenu += enfants.join(""); }
  toString() { return `<${this.#nom}${[...this.#attributs].map(([c, v]) => ` ${c}="${v}"`).join("")}>${this.#contenu}</${this.#nom}>`; }
}
Object.assign(globalThis, { document: { createElementNS: (_: string, nom: string) => new Element(nom) } });

const texte = (attributs: Record<string, string | number>, mot: string) => {
  const noeud = svg("text", attributs);
  noeud.append(mot);
  return noeud;
};

/** Carte 1, avec les lettres que le jeu donne aux îles : de gauche à droite et de haut en bas. */
const ILES: Record<string, Case> = { A: [1, -3], B: [-1, -2], C: [2, -2], D: [-3, 0], E: [3, 0], F: [-2, 2], G: [1, 2], H: [-1, 3] };
const CASES: Case[] = [-3, -2, -1, 0, 1, 2, 3].flatMap((q) => [-3, -2, -1, 0, 1, 2, 3].map((r): Case => [q, r])).filter(([q, r]) => Math.abs(q + r) <= 3);

/** Deux tours du même équipage : Port, E, puis G. Le chiffre de chaque pas est son coût ; test.sh le compare à celui du moteur. */
export function exemple(description: string): string {
  const vents: [Case, Dir][] = [[[1, 0], 0], [[2, 1], 2]];
  const trajet: Case[] = [[0, 0], [1, 0], [2, 0], [3, 0], [2, 1], [1, 2]], couts = [1, 0, 1, 1, 0];
  const d = `M${trajet.map((c) => centre(c).map(n).join(" ")).join("L")}`;
  const balise = (c: Case) => {
    const [x, y] = centre(c), [dx, dy] = colonne(COLONNES[0]!);
    return svg("g", { transform: place([x + dx * 1.25, y + dy * 1.25]) }, svg("circle", { class: "feu", r: 3 }), svg("g", { transform: "scale(.42)" }, silhouette(0, "balise")));
  };
  const dessin = svg("svg", { class: "plateau2d", viewBox: "-63.5 -56.5 127 113", role: "img", "aria-label": description },
    ...CASES.map((c) => svg("path", { class: "case", d: hexagone(9.3, centre(c)) })),
    ...vents.map(([c, dir]) => svg("g", { transform: place(centre(c)) }, dalle("brise", dir))),
    port(), ...Object.values(ILES).map((c) => svg("g", { transform: place(centre(c)) }, ecueil())),
    svg("path", { class: "ligne-gaine", d }), svg("path", { class: "ligne", d }),
    ...couts.map((cout, i) => {
      const [[x1, y1], [x2, y2]] = [centre(trajet[i]!), centre(trajet[i + 1]!)];
      return svg("g", { class: "cout", transform: place([(x1 + x2) / 2, (y1 + y2) / 2]) }, svg("circle", { r: 3.5 }), texte({ y: 1.75, "data-regle": `pas-${i + 1}` }, String(cout)));
    }),
    balise(ILES.E!), balise(ILES.G!),
    ...Object.entries(ILES).map(([lettre, c]) => texte({ class: "lettre", x: n(centre(c)[0]), y: n(centre(c)[1] + 2.1) }, lettre)));
  return `<div class="plateau exemple">${dessin}</div>`;
}

export const vent = (tuile: Tuile): string => String(iconeTuile(tuile, 0));
