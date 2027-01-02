/** Conseil du moment dans la partie guidée. Chaque phrase a sa condition, lue dans l'état reçu :
 *  si la personne joue autre chose que la leçon, elle reçoit un conseil général juste, ou rien. */
import { type Case, memeCase, type MessageEtat } from "./contrat.ts";
import type { Textes } from "./textes.ts";
import { lettreDe, type Visee } from "./vue.ts";

export interface Conseil { texte: string; visee: Visee | null }

/** Le guide accompagne les premiers tours de la personne, puis se tait. */
const TOURS = 4;
const PORT: Case = [0, 0];
const contient = (cases: Case[], c: Case): boolean => cases.some((x) => memeCase(x, c));

/** Les deux leçons du scénario imposé par le serveur (salons.py) : d'où l'on part, ce qu'on vise, l'élan et le ciel qu'il faut. */
const LECONS: (Visee & { de: Case; elan: number; libres: Case[]; cle: "versLePort" | "plusLoin" })[] = [
  { cle: "versLePort", de: PORT, elan: 2, libres: [[2, 0]], tuile: "brise", dir: 0, pose: [1, 0], ile: [3, 0] },
  { cle: "plusLoin", de: [3, 0], elan: 1, libres: [], tuile: "brise", dir: 2, pose: [2, 1], ile: [1, 2] },
];

export function conseiller({ vue, siege, evenements }: MessageEtat, t: Textes): Conseil | null {
  const moi = vue.joueurs[siege]!;
  const monTour = Math.ceil(vue.numero / vue.joueurs.length);
  if (vue.actif !== siege || monTour > TOURS) return null;
  const nom = (c: Case) => lettreDe(vue.iles, c)!;
  const relie = (a: Case, b: Case) => moi.liaisons.some(([x, y]) => (memeCase(x, a) && memeCase(y, b)) || (memeCase(x, b) && memeCase(y, a)));

  const lecon = LECONS.find((l) => memeCase(moi.case, l.de) && moi.energie >= l.elan && vue.offre.includes(l.tuile) && contient(vue.poses, l.pose)
    && contient(vue.iles, l.ile) && !contient(moi.balises, l.ile) && !l.libres.some((c) => vue.tuiles.some((x) => memeCase(x.case, c)))
    && (l.cle === "versLePort" || relie(PORT, l.de)));
  if (lecon) {
    const { tuile, dir, pose, ile } = lecon;
    return { texte: lecon.cle === "versLePort" ? t.guide.versLePort(nom(ile)) : t.guide.plusLoin(nom(ile), nom(lecon.de)), visee: { tuile, dir, pose, ile } };
  }

  const phrases: string[] = [];
  const partage = evenements.find((e) => e.type === "balise" && e.siege === siege && e.points > 0);
  // Un gain reçu pendant le coup d'un autre : il vient de rejoindre une île où la personne avait sa balise.
  if (partage?.type === "balise" && evenements.some((e) => e.type === "pas" && e.siege !== siege)) phrases.push(t.guide.partage(nom(partage.case), partage.points));
  if (moi.energie === 0) phrases.push(t.guide.sansElan);
  else if (monTour === TOURS) phrases.push(t.guide.autresVents);
  else if (vue.iles.some((ile) => !contient(moi.balises, ile))) phrases.push(t.guide.chercher);
  return phrases.length ? { texte: phrases.join(" "), visee: null } : null;
}
