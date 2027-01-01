/** Traduit un instant de la partie en exemplaires de formes. */
import { type Case, memeCase, type Tuile } from "../contrat.ts";
import type { Preparation } from "../plateau.ts";
import type { Situation } from "../vue.ts";
import { bande, cible, contour, equipage, EQUIPAGES, pastille, socle, terrain, tuile } from "./formes.ts";
import { angle, centre, estIle, estPort, HAUT, lieuBalise, lieuPion, type Point, PORT, sol } from "./geometrie.ts";
import type { Instant } from "./recit.ts";
import type { Lieu, Rendu } from "./trois.ts";

const TUILES: Tuile[] = ["brise", "fourche", "tourbillon"];
/** Nombre de cases, et de paires de lieux pour quatre équipages : des places réservées, pas des règles. */
const MAX_CASES = 37, MAX_LIAISONS = 160;
const CHOIX = "#8ff0ff", BLANC = "#ffffff";

export function creerScene(rendu: Rendu, iles: Case[]) {
  const fixe = rendu.calque(terrain(iles), { max: 1, ombre: true });
  const tuiles = TUILES.map((t) => rendu.calque(tuile(t), { max: MAX_CASES }));
  const formes = EQUIPAGES.map((_, siege) => equipage(siege));
  const pions = formes.map((f) => rendu.calque(f, { max: 1, ombre: true }));
  const balises = formes.map((f) => rendu.calque(f, { max: MAX_CASES, ombre: true }));
  const liaisons = rendu.calque(bande(0.072), { max: MAX_LIAISONS });
  const socles = rendu.calque(socle(), { max: 2 });
  const proposees = rendu.calque(contour(false), { max: MAX_CASES });
  const derniere = rendu.calque(contour(false), { max: 1 });
  const choisies = rendu.calque(contour(true), { max: 2 });
  const trajet = rendu.calque(bande(0.17), { max: MAX_CASES, dessus: true });
  const etapes = rendu.calque(pastille(), { max: MAX_CASES, dessus: true });
  const visee = rendu.calque(cible(), { max: 1, dessus: true });
  fixe([{ ou: [0, 0, 0] }]);

  const sur = (c: Case, plus = 0): Point => { const [x, z] = centre(c); return [x, sol(c, iles) + plus, z]; };
  /** Bande couchée entre deux points, à la hauteur du premier. */
  const entre = ([x, z]: readonly number[], [x2, z2]: readonly number[], y: number, part = 1): Lieu => {
    const dx = x2! - x!, dz = z2! - z!;
    return { ou: [x!, y, z!], angle: Math.atan2(dz, dx), taille: [Math.max(1e-3, Math.hypot(dx, dz) * part), 1, 1] };
  };

  return (instant: Instant, { vue, siege: moi }: Situation, preparation: Preparation | null, viser: Case | null): void => {
    const pose = preparation?.pose ?? null, aPoser = pose && vue.offre[pose.place];
    const visibles = aPoser
      ? [...instant.tuiles.filter((t) => !memeCase(t.case, pose.case)), { case: pose.case, tuile: aPoser, dir: pose.dir, taille: 1 }]
      : instant.tuiles;
    TUILES.forEach((genre, i) => tuiles[i]!(visibles.filter((t) => t.tuile === genre).map((t) => {
      const [x, z] = centre(t.case), k = Math.max(0.01, t.taille);
      return { ou: [x, 0, z], angle: angle(t.dir), taille: [k, 1, k] };
    })));

    const debout = instant.pions.map((p, siege): { lieu: Lieu; rayon: number } => {
      const placer = (c: Case) => {
        const seul = !instant.pions.some((autre, s) => s !== siege && memeCase(autre.case, c));
        const vent = visibles.find((t) => t.tuile !== "tourbillon" && memeCase(t.case, c));
        const [x, z, taille] = lieuPion(c, siege, seul, vent ? angle(vent.dir + (vent.tuile === "fourche" ? 0.5 : 0)) : null);
        return [x, sol(c, iles), z, taille] as const;
      };
      let [x, y, z, taille] = placer(p.case);
      if (p.vers) {
        const but = placer(p.vers), k = p.k * p.k * (3 - 2 * p.k);
        x += (but[0] - x) * k;
        y += (but[1] - y) * k + 0.5 * Math.sin(Math.PI * p.k);
        z += (but[2] - z) * k;
        taille += (but[3] - taille) * k;
      }
      return { lieu: { ou: [x, y, z], taille: [taille, taille, taille] }, rayon: taille };
    });
    pions.forEach((calque, siege) => calque(debout[siege] ? [debout[siege].lieu] : []));
    // Cercle clair sous l'équipage de la personne, cercle de couleur sous celui dont on voit le tour.
    socles([...new Set([moi, instant.actif])].flatMap((siege): Lieu[] => {
      const p = siege === null ? undefined : debout[siege];
      return p ? [{ ou: [p.lieu.ou[0], p.lieu.ou[1] + 0.005, p.lieu.ou[2]], taille: [p.rayon, 1, p.rayon], teinte: siege === instant.actif ? CHOIX : BLANC }] : [];
    }));

    // Au Port, une petite marque seulement au bout d'une liaison.
    const arrivees = instant.liaisons.filter((l) => l.longueur === 1 && (estPort(l.a) || estPort(l.b)));
    const marques = new Map([...instant.balises, ...arrivees.map((l) => ({ siege: l.siege, case: PORT, taille: 1 }))].map((b) => [`${b.siege}/${b.case}`, b]));
    balises.forEach((calque, siege) => calque([...marques.values()].filter((b) => b.siege === siege && b.taille > 0).map((b) => {
      const [x, z] = lieuBalise(b.case, siege), k = 0.4 * b.taille;
      return { ou: [x, HAUT.balise, z], taille: [k, k * 0.8, k] };
    })));
    liaisons(instant.liaisons.filter((l) => l.longueur > 0).map((l) => ({
      ...entre(lieuBalise(l.a, l.siege), lieuBalise(l.b, l.siege), HAUT.balise + 0.16, l.longueur), teinte: EQUIPAGES[l.siege]!,
    })));

    const pas = preparation?.trajet ?? [];
    const bord = (c: Case): Point => { const [x, , z] = sur(c); return [x, estIle(c, iles) ? HAUT.balise + 0.12 : sol(c, iles) + 0.03 + (estPort(c) ? 0.02 : 0), z]; };
    proposees((preparation?.possibles ?? []).map((p) => ({ ou: bord(p.case), teinte: CHOIX })));
    derniere(instant.derniere ? [{ ou: bord(instant.derniere), teinte: BLANC }] : []);
    choisies([...(pose ? [pose.case] : []), ...pas.slice(-1)].map((c) => ({ ou: bord(c), teinte: CHOIX })));
    visee(viser ? [{ ou: bord(viser), teinte: BLANC }] : []);
    const depart = vue.actif === null ? null : vue.joueurs[vue.actif]!.case;
    const chemin = depart && pas.length ? [depart, ...pas] : [];
    trajet(chemin.slice(1).map((c, i) => ({ ...entre(centre(chemin[i]!), centre(c), HAUT.ile), teinte: CHOIX })));
    etapes(chemin.slice(1).map((c) => { const [x, z] = centre(c); return { ou: [x, HAUT.ile + 0.05, z], teinte: CHOIX }; }));
  };
}
export type Peindre = ReturnType<typeof creerScene>;
