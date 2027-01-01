/** Plateau en SVG. Masqué aux aides techniques : le composeur et la description disent tout ce qu'il montre. */
import { type Case, type Evenement, memeCase, type Vue } from "../contrat.ts";
import type { FabriquePlateau, Preparation } from "../plateau.ts";
import { TEXTES_PLATEAU } from "../textesplateau.ts";
import { lettresDesIles, type Situation } from "../vue.ts";
import { centre, COLONNES, colonne, dalle, ecueil, hexagone, n, type Point, place, port, silhouette, svg } from "./formes.ts";

const RAYON = 3;
/** Temps de lecture d'un gain quand rien ne bouge. */
const GAIN_IMMOBILE = 2500;
const CASES: Case[] = [];
for (let r = -RAYON; r <= RAYON; r++) for (let q = Math.max(-RAYON, -RAYON - r); q <= Math.min(RAYON, RAYON - r); q++) CASES.push([q, r]);
const cle = (c: Case): string => c.join();
const milieu = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

/** Décalage des pions d'une même case : côte à côte, puis en carré. */
const ECARTS: Point[][] = [[], [[0, 0]], [[-4.2, 0], [4.2, 0]], [[-4.2, 2.6], [4.2, 2.6], [0, -4.2]], [[-4, -3.6], [4, -3.6], [-4, 3.6], [4, 3.6]]];
function placesDesPions(vue: Vue): Point[] {
  return vue.joueurs.map((joueur, siege) => {
    const ici = vue.joueurs.flatMap((j, s) => (memeCase(j.case, joueur.case) ? [s] : []));
    const [x, y] = centre(joueur.case);
    const [dx, dy] = ECARTS[ici.length]?.[ici.indexOf(siege)] ?? [0, 0];
    return [x + dx, y + dy];
  });
}

export const creerPlateau2d: FabriquePlateau = (conteneur, langue, gestes) => {
  const couche = (classe: string) => svg("g", { class: classe });
  const couches = {
    ciel: couche("ciel"), tuiles: couche("tuiles"), iles: couche("iles"), liaisons: couche("liaisons"), possibles: couche("possibles"), pions: couche("pions"),
    balises: couche("balises"), trajet: couche("trajet"), lettres: couche("lettres"), cible: couche("cible"), effets: couche("effets"), prises: couche("prises"),
  };
  const textes = TEXTES_PLATEAU[langue];
  const racine = svg("svg", { class: "plateau2d", viewBox: "-63.5 -56.5 127 113", "aria-hidden": "true", focusable: "false" }, ...Object.values(couches));
  couches.ciel.append(...CASES.map((c) => {
    const [x, y] = centre(c);
    const nom = svg("text", { class: "coordonnees", x: n(x), y: n(y + 1.8) });
    nom.textContent = cle(c).replace(",", ", ");
    return svg("g", {}, svg("path", { class: "case", d: hexagone(9.3, [x, y]) }), nom);
  }));
  couches.prises.append(...CASES.map((c) => svg("path", { class: "prise", "data-case": cle(c), d: hexagone(10, centre(c)) })));
  const toucher = (e: Event) => {
    const touchee = (e.target as Element).getAttribute("data-case");
    if (touchee) gestes.toucher(CASES.find((c) => cle(c) === touchee)!);
  };
  racine.addEventListener("click", toucher);
  conteneur.append(racine);

  const calme = matchMedia("(prefers-reduced-motion: reduce)");
  let animations: Animation[] = [];
  let pions: SVGGElement[] = [];
  let montree: Vue | null = null;
  let seq: number | null = null;
  /** Place des pastilles de gain encore affichées. */
  const boites = new Map<SVGGElement, { x: number; ligne: number; demi: number }>();
  /** Dernière tuile posée, cerclée jusqu'au coup suivant. */
  let derniere: Case | null = null;

  const arreter = () => {
    for (const a of animations) a.cancel();
    animations = [];
  };

  function dessiner({ vue, siege }: Situation): void {
    montree = vue;
    couches.tuiles.replaceChildren(...vue.tuiles.map((t) =>
      svg("g", { transform: place(centre(t.case)), "data-tuile": cle(t.case) }, dalle(t.tuile, t.dir))));
    if (derniere && !vue.tuiles.some((t) => memeCase(t.case, derniere!))) derniere = null;
    if (derniere) couches.tuiles.append(svg("path", { class: "derniere", d: hexagone(9.5, centre(derniere)) }));
    couches.iles.replaceChildren(svg("g", { transform: place([0, 0]) }, port()),
      ...vue.iles.map((ile) => svg("g", { transform: place(centre(ile)) }, ecueil())));
    couches.liaisons.replaceChildren(...vue.joueurs.flatMap((j, s) => j.liaisons.map(([a, b]) => lier(s, a, b))));
    couches.balises.replaceChildren(...vue.joueurs.flatMap((j, s) => j.balises.filter((b) => vue.iles.some((i) => memeCase(i, b))).map((b) => {
      const [x, y] = centre(b), [dx, dy] = colonne(COLONNES[s % 4]!);
      return svg("g", { transform: place([x + dx * 1.25, y + dy * 1.25]), "data-balise": `${s}:${cle(b)}` },
        svg("circle", { class: "feu", r: 3 }), svg("g", { transform: "scale(.42)" }, silhouette(s, "balise")));
    })));
    const lettres = lettresDesIles(vue.iles);
    couches.lettres.replaceChildren(...vue.iles.map((ile, i) => {
      const [x, y] = centre(ile);
      const lettre = svg("text", { class: "lettre", "data-ile": lettres[i]!, "data-ou": cle(ile), x: n(x), y: n(y + 2.1) });
      lettre.textContent = lettres[i]!;
      return lettre;
    }));
    const places = placesDesPions(vue);
    const taille = (c: Case) => [1.2, 1.2, 1, 0.82, 0.76][vue.joueurs.filter((j) => memeCase(j.case, c)).length]!;
    pions = vue.joueurs.map((j, s) => svg("g", { class: `equipage${s === vue.actif ? " actif" : ""}${s === siege ? " moi" : ""}`, transform: place(places[s]!), "data-siege": s },
      svg("g", { transform: `scale(${taille(j.case)})` }, svg("circle", { class: "nacelle", r: 6.1 }), silhouette(s, "pion"))));
    couches.pions.replaceChildren(...pions);
  }

  /** Arc entre deux îles, un peu décalé par siège pour que deux équipages ne se recouvrent pas. */
  function lier(s: number, a: Case, b: Case): SVGGElement {
    const [p, q] = [centre(a), centre(b)];
    const [dx, dy] = [q[0] - p[0], q[1] - p[1]];
    const longueur = Math.hypot(dx, dy);
    // Assez écarté pour laisser lire le vent d'une case située entre les deux.
    const ecart = [-4.5, 4.5, -7, 7][s % 4]! * (dx < 0 || (dx === 0 && dy < 0) ? -1 : 1);
    const [mx, my] = milieu(p, q);
    const d = `M${p.map(n).join(" ")}Q${n(mx - (dy / longueur) * ecart * 2)} ${n(my + (dx / longueur) * ecart * 2)} ${q.map(n).join(" ")}`;
    return svg("g", { class: `liaison siege-${s % 4}`, "data-liaison": `${s}:${[cle(a), cle(b)].sort().join("/")}` },
      svg("path", { class: "gaine", d }), svg("path", { class: "fil", d }));
  }

  function preparer({ vue, siege, enAvant }: Situation, preparation: Preparation | null): void {
    pions.forEach((pion, s) => pion.classList.toggle("actif", s === (enAvant ?? vue.actif)));
    racine.dataset.etape = preparation?.etape ?? "";
    const possibles = preparation?.possibles ?? [];
    const cherchables = new Set(possibles.map((p) => cle(p.case)));
    for (const prise of couches.prises.children) prise.classList.toggle("possible", cherchables.has(prise.getAttribute("data-case")!));
    couches.possibles.replaceChildren(...possibles.map((p) => {
      const cout = svg("text", { y: 1.75 });
      cout.textContent = String(p.cout);
      return svg("g", { transform: place(centre(p.case)) }, svg("path", { class: `lueur${vue.iles.some((i) => memeCase(i, p.case)) ? " ile" : ""}`, d: hexagone(9.1) }),
        preparation!.etape === "trajet" && svg("g", { class: "cout", transform: "translate(0 6.6)" }, svg("circle", { r: 3.5 }), cout));
    }));
    const pose = preparation?.pose;
    const tuile = pose && vue.offre[pose.place];
    const ancienne = couches.tuiles.querySelector(".remplacee");
    ancienne?.classList.remove("remplacee");
    if (pose) couches.tuiles.querySelector(`[data-tuile="${cle(pose.case)}"]`)?.classList.add("remplacee");
    const trajet = preparation?.trajet ?? [];
    // Un pion, ou son arrivée prévue, couvre le milieu de l'île : la lettre passe au bord, en bas.
    const occupees = [...vue.joueurs.map((j) => j.case), ...trajet.slice(-1)];
    vue.iles.forEach((ile, i) => couches.lettres.children[i]!.setAttribute("y", String(n(centre(ile)[1] + (occupees.some((c) => memeCase(c, ile)) ? 9.9 : 2.1)))));
    const points = siege === null ? [] : [vue.joueurs[siege]!.case, ...trajet].map(centre);
    const d = `M${points.map((p) => p.map(n).join(" ")).join("L")}`;
    couches.trajet.replaceChildren(...[
      tuile && pose && svg("g", { transform: place(centre(pose.case)), class: "posee" }, dalle(tuile, pose.dir), svg("path", { class: "contour", d: hexagone(9.1) })),
      trajet.length > 0 && svg("path", { class: "ligne-gaine", d }),
      trajet.length > 0 && svg("path", { class: "ligne", d }),
      trajet.length > 0 && svg("g", { class: "arrivee", transform: `${place(points.at(-1)!)} scale(1.2)` }, svg("circle", { class: "nacelle", r: 6.1 }), silhouette(siege!, "pion")),
    ].filter((x) => x !== false && x != null && x !== undefined) as SVGElement[]);
  }

  let visee: Case | null = null;
  /** Case à toucher d'après le guide : une forme à part, un repère au-dessus de la case, et pas seulement une couleur. */
  function viser(c: Case | null): void {
    if (c === visee || (c && visee && memeCase(c, visee))) return;
    visee = c;
    couches.cible.replaceChildren(...(c ? [svg("g", { transform: place(centre(c)), "data-cible": cle(c) },
      svg("path", { class: "cadre", d: hexagone(9.2) }), svg("path", { class: "pointe", d: "M-4.4-13.6H4.4L0-7Z" }))] : []));
  }

  /** Enchaîne les évènements d'un coup, de l'état d'avant à celui déjà dessiné. Le navigateur s'arrête seul à la fin. */
  function animer(evenements: Evenement[]): void {
    const posee = evenements.find((e) => e.type === "tuile_posee");
    if (posee && montree) {
      derniere = posee.case;
      couches.tuiles.querySelector(".derniere")?.remove();
      couches.tuiles.append(svg("path", { class: "derniere", d: hexagone(9.5, centre(posee.case)) }));
    }
    const gains = evenements.flatMap<{ texte: string; siege: number | null; ou: Case }>((e) => e.type === "balise" && e.points > 0 ? [{ texte: textes.gain(e.points), siege: e.siege, ou: e.case }]
      : e.type === "conserve" && e.gain > 0 ? [{ texte: textes.elanGagne(e.gain), siege: null, ou: montree!.joueurs[e.siege]!.case }] : []);
    if (document.hidden) return; // personne ne regarde : rien ne doit se jouer au retour
    if (calme.matches) {
      // Mouvement réduit : les gains s'affichent sur place, sans bouger, puis s'effacent.
      for (const g of gains) { const mot = ecrireGain(g.texte, g.siege, g.ou); setTimeout(() => mot.remove(), GAIN_IMMOBILE); }
      return;
    }
    const jouer = (noeud: Element | null | undefined, images: Keyframe[], duree: number, delay: number, easing = "ease-out") => {
      if (noeud) animations.push(noeud.animate(images, { duration: duree, delay, easing, fill: "backwards" }));
    };
    let t = 0;
    const pas = evenements.filter((e) => e.type === "pas");
    const debutDuVol = posee ? 300 : 0;
    if (posee) jouer(couches.tuiles.querySelector(`[data-tuile="${cle(posee.case)}"] .dalle`), [{ transform: "scale(1.5)", opacity: 0 }, { transform: "scale(1)", opacity: 1 }], 280, 0);
    if (pas.length) {
      const pion = pions[pas[0]!.siege]!;
      const arrivee = placesDesPions(montree!)[pas[0]!.siege]!;
      const route = [centre(pas[0]!.de), ...pas.map((p) => centre(p.vers))];
      route[route.length - 1] = arrivee;
      jouer(pion, route.map(([x, y]) => ({ transform: `translate(${n(x)}px, ${n(y)}px)` })), 280 * pas.length, debutDuVol, "linear"); // vitesse égale : chaque case est atteinte à l'instant compté plus bas
    }
    t = debutDuVol;
    for (const e of evenements) {
      if (e.type === "pas") t += 280;
      else if (e.type === "balise") {
        const balise = couches.balises.querySelector(`[data-balise="${e.siege}:${cle(e.case)}"]`);
        const signe = balise?.querySelector(".balise");
        if (e.siege === pas[0]?.siege) {
          // Nouvelle balise : rien, pas même son disque, avant l'arrivée du pion.
          jouer(balise, [{ opacity: 0 }, { opacity: 1 }], 100, t);
          jouer(signe, [{ transform: "scale(3)", opacity: 0 }, { transform: "scale(1)", opacity: 1 }], 250, t);
        } else jouer(signe, [{ transform: "scale(1)" }, { transform: "scale(1.8)" }, { transform: "scale(1)" }], 250, t); // déjà là : elle rapporte
        if (e.points > 0) monter(textes.gain(e.points), e.siege, e.case, t);
      } else if (e.type === "liaison") {
        const noeud = couches.liaisons.querySelector(`[data-liaison="${e.siege}:${[cle(e.a), cle(e.b)].sort().join("/")}"]`);
        jouer(noeud, [{ opacity: 0 }, { opacity: 1 }], 300, t);
      } else if (e.type === "conserve" && e.gain > 0) monter(textes.elanGagne(e.gain), null, montree!.joueurs[e.siege]!.case, t);
    }

    /** Le gain apparaît presque sur place : deux pastilles voisines ne se croisent pas en chemin. */
    function monter(texte: string, s: number | null, ou: Case, quand: number): void {
      const mot = ecrireGain(texte, s, ou);
      const a = mot.animate([{ opacity: 0, transform: "translateY(1px)" }, { opacity: 1, transform: "none", offset: 0.2 }, { opacity: 1, transform: "none", offset: 0.75 }, { opacity: 0, transform: "translateY(-1px)" }],
        { duration: 2000, delay: quand, fill: "both" });
      a.onfinish = () => mot.remove();
    }
  }

  /** Une pastille par gain, à la taille de son texte. Aucune n'en recouvre une autre, ni ne sort du plateau. */
  function ecrireGain(texte: string, s: number | null, ou: Case): SVGGElement {
    const ecrit = svg("text", { x: s === null ? 0 : 3, y: 2.1 });
    ecrit.textContent = texte;
    const fond = svg("rect", { y: -3.9, height: 7.8, rx: 3.9 }), corps = svg("g", {}, fond, ecrit);
    const mot = svg("g", { class: `gain ${s === null ? "elan-gagne" : `siege-${s % 4}`}`, "data-gain": cle(ou) }, corps);
    couches.effets.append(mot);
    const demi = ecrit.getComputedTextLength() / 2 + (s === null ? 2.5 : 5.5), bord = 63 - demi;
    fond.setAttribute("x", String(n(-demi)));
    fond.setAttribute("width", String(n(demi * 2)));
    if (s !== null) corps.append(svg("g", { transform: `${place([4.4 - demi, 0])} scale(.42)` }, silhouette(s, "balise")));
    const [cx, y] = centre(ou), x = Math.max(-bord, Math.min(bord, cx));
    const libre = (ligne: number) => Math.abs(ligne) <= 51 && ![...boites].some(([autre, b]) => autre.isConnected && Math.abs(b.ligne - ligne) < 8.2 && Math.abs(b.x - x) < b.demi + demi + 0.4);
    // Au-dessus du pion, puis de plus en plus haut ; près du haut, la pile descend sous le pion.
    const monte = Array.from({ length: 12 }, (_, i) => y - 11 - i * 8.4), descend = Array.from({ length: 12 }, (_, i) => y + 13 + i * 8.4);
    const lignes = y < -25 ? [...descend, ...monte] : [...monte, ...descend];
    const ligne = lignes.find(libre) ?? lignes[0]!;
    boites.set(mot, { x, ligne, demi });
    for (const ancien of boites.keys()) if (!ancien.isConnected) boites.delete(ancien);
    corps.setAttribute("transform", place([x, ligne]));
    return mot;
  }

  return {
    montrer(situation, preparation, reperes) {
      // Même seq, même plateau : seule la préparation change, et le coup en train de se jouer continue dessous.
      if (situation.seq !== seq) {
        // Un saut en arrière ou en avant n'a plus rien à voir avec les gains affichés ; le coup suivant, si.
        if (situation.seq !== (seq ?? 0) + 1) couches.effets.replaceChildren();
        seq = situation.seq;
        arreter();
        derniere = null;
        dessiner(situation);
      }
      preparer(situation, preparation);
      viser(reperes.viser);
      racine.classList.toggle("reperee", reperes.coordonnees);
    },
    animer,
    detruire() {
      arreter();
      racine.removeEventListener("click", toucher);
      racine.remove();
    },
  };
};
