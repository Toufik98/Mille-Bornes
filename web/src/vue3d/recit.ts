/** Ce que le plateau montre à un instant donné, calculé depuis l'état final et les évènements. Ni moteur 3D, ni horloge. */
import { type Case, type Dir, type Evenement, memeCase, type Tuile, type Vue } from "../contrat.ts";
import { estPort } from "./geometrie.ts";

export interface Instant {
  /** Siège mis en avant : celui dont on voit le coup, puis celui dont c'est le tour. */
  actif: number | null;
  /** Dernière tuile posée, entourée jusqu'au coup suivant. */
  derniere: Case | null;
  tuiles: { case: Case; tuile: Tuile; dir: Dir; taille: number }[];
  /** Par siège. `vers` et `k` (0 à 1) : en route vers la case suivante. */
  pions: { case: Case; vers: Case | null; k: number }[];
  balises: { siege: number; case: Case; taille: number }[];
  liaisons: { siege: number; a: Case; b: Case; longueur: number }[];
  annonces: { sorte: "points" | "elan"; siege: number; case: Case; valeur: number }[];
}

/** Chacun a le Port dès le départ : aucune balise n'y est montrée. */
export function repos(vue: Vue, derniere: Case | null = null): Instant {
  return {
    actif: vue.actif,
    derniere,
    tuiles: vue.tuiles.map((t) => ({ ...t, taille: 1 })),
    pions: vue.joueurs.map((j) => ({ case: j.case, vers: null, k: 0 })),
    balises: vue.joueurs.flatMap((j, siege) => j.balises.filter((c) => !estPort(c)).map((c) => ({ siege, case: c, taille: 1 }))),
    liaisons: vue.joueurs.flatMap((j, siege) => j.liaisons.map(([a, b]) => ({ siege, a, b, longueur: 1 }))),
    annonces: [],
  };
}

/** Mêmes temps que le composeur, qui montre le coup suivant dès que celui-ci a eu le temps d'être vu. */
const POSE = 300, PAS = 280, BALISE = 250;
/** Un gain reste lisible pendant que la suite se joue. */
export const ANNONCE = 1100;

interface Scene { evenement: Evenement; debut: number; duree: number }
export interface Gain { debut: number; duree?: number; annonce: Instant["annonces"][number] }
export interface Recit { total: number; gains: Gain[]; a(temps: number): Instant }

export function raconter(vue: Vue, evenements: Evenement[]): Recit {
  const scenes: Scene[] = [];
  const gains: Gain[] = [];
  let t = 0;
  const ajouter = (evenement: Evenement, debut: number, duree: number) => { scenes.push({ evenement, debut, duree }); };
  const annoncer = (debut: number, sorte: "points" | "elan", siege: number, c: Case, valeur: number) => {
    if (valeur > 0) gains.push({ debut, annonce: { sorte, siege, case: c, valeur } });
  };
  evenements.forEach((e, i) => {
    if (e.type === "tuile_posee") { ajouter(e, t, POSE); t += POSE; }
    if (e.type === "pas") { ajouter(e, t, PAS); t += PAS; }
    if (e.type === "balise") {
      // Les points de ceux qui étaient déjà sur l'île s'affichent avec ceux de l'arrivant.
      const debut = evenements[i - 1]?.type === "balise" ? scenes.at(-1)!.debut : t;
      ajouter(e, debut, BALISE);
      annoncer(debut, "points", e.siege, e.case, e.points);
      t = debut + BALISE;
    }
    // Une liaison se tend sans faire attendre la suite.
    if (e.type === "liaison") ajouter(e, t, PAS);
    if (e.type === "conserve") annoncer(t, "elan", e.siege, vue.joueurs[e.siege]!.case, e.gain);
  });
  const total = Math.max(t, ...scenes.map((s) => s.debut + s.duree), ...gains.map((g) => g.debut + ANNONCE));
  const marcheur = evenements.find((e) => e.type === "pas" || e.type === "conserve")?.siege;
  const posee = evenements.find((e) => e.type === "tuile_posee");
  const final = repos(vue, posee?.case);
  return {
    total,
    gains,
    a(temps) {
      if (temps >= total) return final;
      const instant: Instant = {
        ...final, actif: temps < t ? marcheur ?? final.actif : final.actif, tuiles: [...final.tuiles], pions: [...final.pions],
        annonces: gains.filter((g) => temps >= g.debut && temps < g.debut + ANNONCE).map((g) => g.annonce),
      };
      const balises = new Map(final.balises.map((b) => [`${b.siege}/${b.case}`, b]));
      let enRoute = false;
      for (const { evenement: e, debut, duree } of scenes) {
        const k = Math.min(1, Math.max(0, (temps - debut) / duree));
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
        } else if (e.type === "liaison") {
          instant.liaisons = instant.liaisons.map((l) => {
            if (l.siege !== e.siege || !(memeCase(l.a, e.a) && memeCase(l.b, e.b) || memeCase(l.a, e.b) && memeCase(l.b, e.a))) return l;
            return { siege: l.siege, a: e.a, b: e.b, longueur: k };
          });
        }
      }
      instant.balises = [...balises.values()];
      return instant;
    },
  };
}
