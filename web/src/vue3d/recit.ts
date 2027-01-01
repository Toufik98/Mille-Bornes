/** Ce que le plateau montre à un instant donné, calculé depuis l'état final et les évènements. Ni moteur 3D, ni horloge. */
import { type Case, type Dir, type Evenement, memeCase, type Tuile, type Vue } from "../contrat.ts";
import { estPort } from "./geometrie.ts";

export interface Instant {
  /** Siège mis en avant : celui dont on voit le coup, puis celui dont c'est le tour. */
  actif: number | null;
  tuiles: { case: Case; tuile: Tuile; dir: Dir; taille: number }[];
  /** Par siège. `vers` et `k` (0 à 1) : en route vers la case suivante. */
  pions: { case: Case; vers: Case | null; k: number }[];
  balises: { siege: number; case: Case; taille: number }[];
  liaisons: { siege: number; a: Case; b: Case; longueur: number }[];
  annonces: { sorte: "points" | "elan"; siege: number; case: Case; valeur: number }[];
}

/** Chacun a le Port dès le départ : aucune balise n'y est montrée. */
export function repos(vue: Vue): Instant {
  return {
    actif: vue.actif,
    tuiles: vue.tuiles.map((t) => ({ ...t, taille: 1 })),
    pions: vue.joueurs.map((j) => ({ case: j.case, vers: null, k: 0 })),
    balises: vue.joueurs.flatMap((j, siege) => j.balises.filter((c) => !estPort(c)).map((c) => ({ siege, case: c, taille: 1 }))),
    liaisons: vue.joueurs.flatMap((j, siege) => j.liaisons.map(([a, b]) => ({ siege, a, b, longueur: 1 }))),
    annonces: [],
  };
}

const DUREES: Partial<Record<Evenement["type"], number>> = { tuile_posee: 350, pas: 340, balise: 600, liaison: 350, conserve: 800 };
/** Un long trajet accélère plutôt que de faire attendre la personne suivante. */
const TOTAL_MAX = 3500;

interface Scene { evenement: Evenement; debut: number; duree: number }
export interface Recit { total: number; a(temps: number): Instant }

export function raconter(vue: Vue, evenements: Evenement[]): Recit {
  const scenes: Scene[] = [];
  let fin = 0;
  for (const evenement of evenements) {
    const duree = DUREES[evenement.type];
    if (!duree) continue;
    const avant = scenes.at(-1);
    // Les points de ceux qui étaient déjà sur l'île s'affichent avec ceux de l'arrivant.
    const ensemble = evenement.type === "balise" && avant?.evenement.type === "balise";
    const debut = ensemble ? avant.debut : fin;
    scenes.push({ evenement, debut, duree });
    fin = debut + duree;
  }
  const vitesse = Math.max(1, fin / TOTAL_MAX);
  const marcheur = evenements.find((e) => e.type === "pas" || e.type === "conserve")?.siege;
  const final = repos(vue);
  const total = Math.min(fin, TOTAL_MAX);
  return {
    total,
    a(temps) {
      if (temps >= total) return final;
      const instant: Instant = { ...final, actif: marcheur ?? final.actif, tuiles: [...final.tuiles], pions: [...final.pions], annonces: [] };
      const balises = new Map(final.balises.map((b) => [`${b.siege}/${b.case}`, b]));
      let enRoute = false;
      for (const { evenement: e, debut, duree } of scenes) {
        const k = Math.min(1, Math.max(0, (temps * vitesse - debut) / duree));
        if (k === 1) continue;
        if (e.type === "tuile_posee") {
          instant.tuiles = instant.tuiles.filter((t) => !memeCase(t.case, e.case));
          // L'ancienne tuile disparaît, puis la nouvelle grandit.
          const ancienne = e.remplacee && k < 0.4;
          if (ancienne) instant.tuiles.push({ case: e.case, ...e.remplacee!, taille: 1 - k / 0.4 });
          else instant.tuiles.push({ case: e.case, tuile: e.tuile, dir: e.dir, taille: e.remplacee ? (k - 0.4) / 0.6 : k });
        } else if (e.type === "pas" && !enRoute) {
          enRoute = true;
          instant.pions[e.siege] = { case: e.de, vers: e.vers, k };
        } else if (e.type === "balise") {
          const cle = `${e.siege}/${e.case}`, b = balises.get(cle);
          if (b) balises.set(cle, { ...b, taille: e.siege === marcheur ? Math.min(1, 2 * k) : 1 + 0.5 * Math.sin(Math.PI * k) });
          if (k > 0) instant.annonces.push({ sorte: "points", siege: e.siege, case: e.case, valeur: e.points });
        } else if (e.type === "liaison") {
          instant.liaisons = instant.liaisons.map((l) => {
            if (l.siege !== e.siege || !(memeCase(l.a, e.a) && memeCase(l.b, e.b) || memeCase(l.a, e.b) && memeCase(l.b, e.a))) return l;
            return { siege: l.siege, a: e.a, b: e.b, longueur: k };
          });
        } else if (e.type === "conserve" && k > 0) {
          instant.annonces.push({ sorte: "elan", siege: e.siege, case: vue.joueurs[e.siege]!.case, valeur: e.gain });
        }
      }
      instant.balises = [...balises.values()];
      return instant;
    },
  };
}
