/** Plateau en relief : chargé à la demande, il dessine seulement quand quelque chose change. */
import type { Case, Evenement } from "../contrat.ts";
import { ecrire, el, remplir } from "../dom.ts";
import type { FabriquePlateau, Preparation, Reperes } from "../plateau.ts";
import { lettresDesIles, type Situation } from "../vue.ts";
import { designe } from "./choix.ts";
import { SOMBRE } from "./formes.ts";
import { rangerGains } from "./etiquettes.ts";
import { CASES, centre, dessusDe, estIle, estPort, lieuLettre, type Point } from "./geometrie.ts";
import { ANNONCE, type Gain, type Instant, raconter, type Recit, repos } from "./recit.ts";
import { creerScene, type Peindre } from "./scene.ts";
import { TEXTES_3D } from "./textes.ts";
import { ouvrirRendu, type Rendu } from "./trois.ts";

const DENSITE_MAX = 2;
/** Un toucher bref et immobile désigne une case ; tout le reste est un geste de caméra. */
const TOUCHER_PX = 9, TOUCHER_MS = 600;
/** Un coût affiché désigne sa case, même si un relief passe devant elle. */
const ETIQUETTE_PX = 14;
/** Temps de lecture d'un gain quand rien ne bouge. */
const GAIN_IMMOBILE = 2500;

/** Le texte suit la taille choisie par la personne, sans jamais cacher le plateau : `vmin` le borne.
 *  Chaque sorte d'étiquette a sa forme : lettre carrée et claire, coordonnées petites, coût rond, gain allongé. */
const COMMUN = { position: "absolute", left: "0", top: "0", whiteSpace: "nowrap", font: "700 min(.875rem, 4.5vmin)/1.5 system-ui, sans-serif" };
const SOMBRES = { ...COMMUN, padding: "0 .4em", borderRadius: "1em", color: "#fff", background: SOMBRE };
const STYLES = {
  lettre: { ...COMMUN, fontSize: "min(.8125rem, 4.2vmin)", lineHeight: "1.15", minWidth: "1.25em", textAlign: "center", borderRadius: ".2em", color: SOMBRE, background: "#f4f7f8", boxShadow: `0 0 0 1.5px ${SOMBRE}` },
  coordonnees: { ...SOMBRES, fontSize: "min(.6875rem, 3.6vmin)", fontWeight: "400", padding: "0 .3em" },
  cout: SOMBRES,
  gain: SOMBRES,
};
interface Note { sorte: keyof typeof STYLES; texte: string; case: Case; ou: Point; bas: number }

export const creerPlateau3d: FabriquePlateau = (conteneur, langue, gestes) => {
  const t = TEXTES_3D[langue];
  const toile = el("canvas"), etiquettes = el("div");
  const scene = el("div", { "aria-hidden": "true" }, toile, etiquettes);
  const changer = el("button", { type: "button", onclick: () => { if (!bougee) dessus = !dessus; bougee = false; cadrer(); } });
  // Le bouton est au-dessus du plateau, sur la même bande que celui de la page : aucune case n'est couverte.
  const bande = el("div", {}, changer), racine = el("div", {}, bande, scene);
  // La politique de sécurité interdit les attributs style ; ces affectations, elles, sont permises.
  Object.assign(bande.style, { padding: ".4rem .5rem", fontSize: ".875rem" });
  // La page fixe la taille du cadre ; la scène prend toute la hauteur que le bouton laisse.
  Object.assign(racine.style, { position: "absolute", inset: "0", display: "flex", flexDirection: "column" });
  Object.assign(scene.style, { position: "relative", overflow: "hidden", flex: "1", minHeight: "0" });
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
  let situation: Situation | null = null, derniere: Case | null = null, preparation: Preparation | null = null, reperes: Reperes = { viser: null, coordonnees: false }, peindre: Peindre | null = null;
  let recit: (Recit & { debut: number | null }) | null = null;
  /** Gains du coup d'avant, à l'heure de la page : ils restent lisibles pendant que le coup suivant se joue. */
  let restes: Gain[] = [];
  let notes: (Note & { noeud: HTMLElement; x: number; y: number; demi: number; haut: number })[] = [], notesMontrees = "";

  function demander(): void {
    if (rendu && !detruit) attendue ||= requestAnimationFrame(image);
  }
  function image(maintenant: number): void {
    attendue = 0;
    if (!rendu || !situation) return;
    if (recit || restes.length) {
      if (recit) recit.debut ??= maintenant;
      if (recit && maintenant - recit.debut! >= recit.total) recit = null;
      restes = restes.filter((g) => maintenant < g.debut + (g.duree ?? ANNONCE));
      const instant = recit ? recit.a(maintenant - recit.debut!) : repos(situation.vue, derniere);
      composer({ ...instant, annonces: [...restes.filter((g) => maintenant >= g.debut).map((g) => g.annonce), ...instant.annonces] });
      if (recit || restes.length) demander();
    }
    rendu.image();
    const [bx, bz] = rendu.versLeBas();
    for (const note of notes) {
      const { sorte, ou, bas, haut, demi } = note, [px, y] = rendu.projeter([ou[0] + bx * bas, ou[1], ou[2] + bz * bas]);
      // Une lettre au bord du plateau reste entière, filet compris.
      const x = sorte === "lettre" ? Math.max(demi + 2, px) : px;
      // Un gain se place au-dessus de l'équipage qui l'obtient.
      Object.assign(note, { x, y: sorte === "gain" ? y - haut : y });
    }
    const gains = notes.filter((n) => n.sorte === "gain");
    rangerGains(gains, toile.clientWidth, toile.clientHeight, gains[0]?.haut ?? 0).forEach((boite, i) => Object.assign(gains[i]!, boite));
    for (const { noeud, x, y } of notes) noeud.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
  }

  function composer(instant: Instant): void {
    const { vue, noms } = situation!;
    peindre!(instant, situation!, preparation, reperes.viser);
    const sur = (c: Case): Point => { const [x, z] = centre(c); return [x, dessusDe(c, vue.iles), z]; };
    const voulues: Note[] = [
      ...lettresDesIles(vue.iles).map((texte, i): Note => ({ sorte: "lettre", texte, case: vue.iles[i]!, ou: lieuLettre(vue.iles[i]!), bas: 0 })),
      ...(reperes.coordonnees ? CASES.filter((c) => !estIle(c, vue.iles) && !estPort(c)) : [])
        .map((c): Note => ({ sorte: "coordonnees", texte: c.join(", "), case: c, ou: sur(c), bas: -0.55 })),
      // Le coût se place en bas de la case : la flèche du vent reste visible.
      ...(preparation?.etape === "trajet" ? preparation.possibles.map((p): Note => ({ sorte: "cout", texte: String(p.cout), case: p.case, ou: sur(p.case), bas: 0.45 })) : []),
      ...instant.annonces.map((a): Note => ({ sorte: "gain", texte: t[a.sorte](noms[a.siege]!, a.valeur), case: a.case, ou: sur(a.case), bas: 0 })),
    ];
    const cle = JSON.stringify(voulues);
    if (cle === notesMontrees) return;
    notesMontrees = cle;
    notes = voulues.map((n) => {
      const noeud = el("span", {}, n.texte);
      Object.assign(noeud.style, STYLES[n.sorte]);
      return { ...n, noeud, x: 0, y: 0, demi: 0, haut: 0 };
    });
    remplir(etiquettes, ...notes.map((n) => n.noeud));
    // Mesurées une fois écrites : leur taille suit celle du texte choisie par la personne.
    for (const n of notes) Object.assign(n, { demi: n.noeud.offsetWidth / 2, haut: n.noeud.offsetHeight });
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
    const note = notes.filter((n) => n.sorte === "cout" && loin(n) <= ETIQUETTE_PX).sort((a, b) => loin(a) - loin(b))[0];
    if (note) return note.case;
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
    montrer(nouvelle, coup, ajouts) {
      if (!rendu || detruit) return;
      // Les îles ne changent pas pendant une partie.
      peindre ??= creerScene(rendu, nouvelle.vue.iles);
      // Même état : le coup en train de se jouer continue, la préparation s'affiche par-dessus.
      if (situation?.seq !== nouvelle.seq) {
        // Un saut dans la relecture, lui, n'a plus rien à voir avec les gains affichés.
        const debut = recit?.debut;
        if (nouvelle.seq !== (situation?.seq ?? 0) + 1) restes = [];
        else if (debut != null) restes = [...restes, ...recit!.gains.map((g) => ({ ...g, debut: debut + g.debut }))];
        recit = derniere = null;
      }
      situation = nouvelle;
      preparation = coup;
      reperes = ajouts;
      if (!recit) composer(repos(nouvelle.vue, derniere));
      demander();
    },
    animer(evenements: Evenement[]) {
      if (!rendu || detruit || !situation) return;
      derniere = evenements.find((e) => e.type === "tuile_posee")?.case ?? derniere;
      const suite = raconter(situation.vue, evenements);
      if (calme.matches || document.hidden) {
        // Sans mouvement : le plateau est déjà à jour, et les gains s'affichent sur place le temps d'être lus.
        if (!document.hidden) restes = [...restes, ...suite.gains.map((g) => ({ ...g, debut: performance.now(), duree: GAIN_IMMOBILE }))];
        composer(repos(situation.vue, derniere));
        return demander();
      }
      recit = { ...suite, debut: null };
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
