/** Plateau en relief : chargé à la demande, il dessine seulement quand quelque chose change. */
import type { Case, Evenement } from "../contrat.ts";
import { ecrire, el, remplir } from "../dom.ts";
import type { FabriquePlateau, Preparation } from "../plateau.ts";
import type { Situation } from "../vue.ts";
import { designe } from "./choix.ts";
import { SOMBRE } from "./formes.ts";
import { CASES, centre, dessusDe, type Point } from "./geometrie.ts";
import { type Instant, raconter, type Recit, repos } from "./recit.ts";
import { creerScene, type Peindre } from "./scene.ts";
import { TEXTES_3D } from "./textes.ts";
import { ouvrirRendu, type Rendu } from "./trois.ts";

const DENSITE_MAX = 2;
/** Un toucher bref et immobile désigne une case ; tout le reste est un geste de caméra. */
const TOUCHER_PX = 9, TOUCHER_MS = 600;
/** Un coût affiché désigne sa case, même si un relief passe devant elle. */
const ETIQUETTE_PX = 14;

export const creerPlateau3d: FabriquePlateau = (conteneur, langue, gestes) => {
  const t = TEXTES_3D[langue];
  const toile = el("canvas"), etiquettes = el("div");
  const scene = el("div", { "aria-hidden": "true" }, toile, etiquettes);
  const changer = el("button", { type: "button", onclick: () => { if (!bougee) dessus = !dessus; bougee = false; cadrer(); } });
  // Le bouton est au-dessus du plateau, sur la même bande que celui de la page : aucune case n'est couverte.
  const bande = el("div", {}, changer), racine = el("div", {}, bande, scene);
  // La politique de sécurité interdit les attributs style ; ces affectations, elles, sont permises.
  Object.assign(bande.style, { padding: ".4rem .5rem", fontSize: ".875rem" });
  Object.assign(scene.style, { position: "relative", overflow: "hidden", aspectRatio: "1.06", maxHeight: "72svh", width: "100%" });
  Object.assign(toile.style, { position: "absolute", inset: "0", width: "100%", height: "100%", display: "block" });
  Object.assign(etiquettes.style, { position: "absolute", inset: "0", pointerEvents: "none" });
  conteneur.append(racine);

  let rendu: Rendu | null = null;
  try {
    rendu = ouvrirRendu(toile, demander);
  } catch {
    // La page n'a pas encore reçu ce plateau : la prévenir juste après.
    queueMicrotask(() => { if (!detruit) gestes.abandonner(); });
  }
  const calme = matchMedia("(prefers-reduced-motion: reduce)");
  let detruit = false, attendue = 0, dessus = matchMedia("(pointer: coarse)").matches, bougee = false;
  let situation: Situation | null = null, derniere: Case | null = null, preparation: Preparation | null = null, peindre: Peindre | null = null;
  let recit: (Recit & { debut: number | null }) | null = null;
  let notes: { noeud: HTMLElement; ou: Point; rang: number; bas: number; cout: Case | null; x: number; y: number; demi: number }[] = [], notesMontrees = "";

  function demander(): void {
    if (rendu && !detruit) attendue ||= requestAnimationFrame(image);
  }
  function image(maintenant: number): void {
    attendue = 0;
    if (!rendu || !situation) return;
    if (recit) {
      recit.debut ??= maintenant;
      const temps = maintenant - recit.debut;
      if (temps >= recit.total) { recit = null; composer(repos(situation.vue, derniere)); } else { composer(recit.a(temps)); demander(); }
    }
    rendu.image();
    const [bx, bz] = rendu.versLeBas();
    for (const note of notes) {
      const { noeud, ou, rang, bas, demi } = note;
      const [px, py] = rendu.projeter([ou[0] + bx * bas, ou[1], ou[2] + bz * bas]);
      // Une annonce près du bord reste entière ; un coût, lui, ne quitte pas sa case.
      const x = note.cout ? px : Math.min(toile.clientWidth - demi, Math.max(demi, px)), y = note.cout ? py : Math.max(12, py + rang * 24);
      Object.assign(note, { x, y });
      noeud.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
    }
  }

  function composer(instant: Instant): void {
    const { vue, noms } = situation!;
    peindre!(instant, situation!, preparation);
    // Le coût se place en bas de la case : la flèche du vent reste visible.
    const textes = [
      ...(preparation?.etape === "trajet" ? preparation.possibles.map((p) => ({ c: p.case, texte: String(p.cout), rang: 0, bas: 0.45, cout: p.case })) : []),
      ...instant.annonces.map((a, i) => ({ c: a.case, texte: t[a.sorte](noms[a.siege]!, a.valeur), rang: i - 1, bas: 0, cout: null })),
    ];
    const cle = JSON.stringify(textes);
    if (cle === notesMontrees) return;
    notesMontrees = cle;
    notes = textes.map(({ c, texte, rang, bas, cout }) => {
      const noeud = el("span", {}, texte), [x, z] = centre(c);
      Object.assign(noeud.style, {
        position: "absolute", left: "0", top: "0", padding: "0 .4em", borderRadius: "1em", whiteSpace: "nowrap",
        font: "700 .875rem/1.5 system-ui, sans-serif", color: "#fff", background: SOMBRE,
      });
      return { noeud, ou: [x, dessusDe(c, vue.iles), z], rang, bas, cout, x: 0, y: 0, demi: 0 };
    });
    remplir(etiquettes, ...notes.map((n) => n.noeud));
    for (const n of notes) n.demi = n.noeud.offsetWidth / 2;
  }

  /** Un seul bouton : il rend d'abord le point de vue de départ, puis change de vue. */
  const nommer = () => ecrire(changer, bougee ? t.recentrer : dessus ? t.incline : t.dessus);

  /** Le plateau entier tient dans la toile, sauf si la personne a choisi son point de vue. */
  function cadrer(): void {
    nommer();
    const { clientWidth: l, clientHeight: h } = toile;
    if (!rendu || !l || !h) return;
    rendu.gestesTactiles(!dessus);
    rendu.taille(l, h, Math.min(devicePixelRatio, DENSITE_MAX));
    if (bougee) return;
    const inclinaison = dessus ? 0.001 : 0.68;
    const bords: Point[] = CASES.flatMap((c) => {
      const [x, z] = centre(c);
      return [[x - 0.9, 0, z], [x + 0.9, 0, z], [x, 0, z + 1], [x, 0, z - 1], [x, 1, z - 0.5]] as Point[];
    });
    let pres = 10, loin = 70;
    for (let i = 0; i < 14; i++) {
      const distance = (pres + loin) / 2;
      rendu.camera(inclinaison, distance);
      if (bords.every((p) => { const [x, y] = rendu.projeter(p); return x > 3 && x < l - 3 && y > 3 && y < h - 3; })) loin = distance; else pres = distance;
    }
    rendu.camera(inclinaison, loin);
    demander();
  }

  const perdre = (e: Event) => { e.preventDefault(); gestes.abandonner(); };
  const viser = (e: MouseEvent): Case | null => {
    const boite = toile.getBoundingClientRect(), x = e.clientX - boite.left, y = e.clientY - boite.top;
    const loin = (n: { x: number; y: number }) => Math.hypot(n.x - x, n.y - y);
    const note = notes.filter((n) => n.cout && loin(n) <= ETIQUETTE_PX).sort((a, b) => loin(a) - loin(b))[0];
    if (note) return note.cout;
    const { origine, sens } = rendu!.rayon(x, y);
    return designe(origine, sens, situation!.vue.iles);
  };
  const doigts = new Set<number>();
  let appui: { x: number; y: number; quand: number } | null = null;
  const baisser = (e: PointerEvent) => {
    doigts.add(e.pointerId);
    appui = doigts.size === 1 && e.button === 0 ? { x: e.clientX, y: e.clientY, quand: e.timeStamp } : null;
  };
  const glisser = (e: PointerEvent) => {
    if (doigts.size && !(dessus && e.pointerType === "touch") && (!appui || Math.hypot(e.clientX - appui.x, e.clientY - appui.y) > TOUCHER_PX)) bouger();
  };
  const lever = (e: PointerEvent) => {
    doigts.delete(e.pointerId);
    const debut = appui;
    appui = null;
    if (e.type === "pointercancel" || !debut || !situation || Math.hypot(e.clientX - debut.x, e.clientY - debut.y) > TOUCHER_PX || e.timeStamp - debut.quand > TOUCHER_MS) return;
    const c = viser(e);
    if (c) gestes.toucher(c);
  };
  /** La molette fait défiler la page ; avec Ctrl, ou au pincement du pavé tactile, elle approche le plateau. */
  const rouler = (e: WheelEvent) => { if (e.ctrlKey) bouger(); else e.stopPropagation(); };
  const bouger = () => { bougee = true; nommer(); };

  const observateur = new ResizeObserver(cadrer);
  if (rendu) {
    toile.addEventListener("webglcontextlost", perdre);
    toile.addEventListener("pointerdown", baisser);
    toile.addEventListener("pointermove", glisser);
    toile.addEventListener("pointerup", lever);
    toile.addEventListener("pointercancel", lever);
    scene.addEventListener("wheel", rouler, { capture: true, passive: true });
    cadrer();
    observateur.observe(toile);
  }

  return {
    montrer(nouvelle, coup) {
      if (!rendu || detruit) return;
      // Les îles ne changent pas pendant une partie.
      peindre ??= creerScene(rendu, nouvelle.vue.iles);
      // Même état : le coup en train de se jouer continue, la préparation s'affiche par-dessus.
      if (situation?.seq !== nouvelle.seq) recit = derniere = null;
      situation = nouvelle;
      preparation = coup;
      if (!recit) composer(repos(nouvelle.vue, derniere));
      demander();
    },
    animer(evenements: Evenement[]) {
      if (!rendu || detruit || !situation) return;
      derniere = evenements.find((e) => e.type === "tuile_posee")?.case ?? derniere;
      if (calme.matches) return composer(repos(situation.vue, derniere));
      recit = { ...raconter(situation.vue, evenements), debut: null };
      demander();
    },
    detruire() {
      if (detruit) return;
      detruit = true;
      cancelAnimationFrame(attendue);
      observateur.disconnect();
      toile.removeEventListener("webglcontextlost", perdre);
      toile.removeEventListener("pointerdown", baisser);
      toile.removeEventListener("pointermove", glisser);
      toile.removeEventListener("pointerup", lever);
      toile.removeEventListener("pointercancel", lever);
      scene.removeEventListener("wheel", rouler, { capture: true });
      rendu?.fermer();
      racine.remove();
    },
  };
};
