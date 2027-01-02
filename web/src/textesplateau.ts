/** Textes du plateau, du composeur et du premier écran. Aucun nombre des règles ici : ils sont lus dans la partie. */
import type { Langue, Tuile } from "./contrat.ts";

const fr = {
  consigne: {
    pose: "Choisissez un vent, puis touchez la case de ciel où le poser.",
    depart: "Touchez où aller : le chiffre est l'élan dépensé. Ou restez ici.",
    suite: "Continuez plus loin, ou validez.",
    bloque: "Aucune case à portée. Restez ici pour reprendre de l'élan.",
    arrete: "Le trajet s'arrête là. Validez, ou annulez.",
    loin: "Cette case est hors de portée avec votre élan.",
    refusee: {
      port: "Le Port ne reçoit pas de vent. Touchez une case éclairée.",
      ile: "Une île ne reçoit pas de vent. Touchez une case éclairée.",
      equipage: "Un équipage est sur cette case. Touchez une case éclairée.",
      recente: "Un vent vient d'être posé ici : cette case attend un tour. Touchez une case éclairée.",
    },
  },
  bilan: (cout: number, reste: number, points: number, gain: number) =>
    `Coût ${cout}, élan restant ${reste}. Points : ${points}${gain > 0 ? ` (+${gain})` : ""}.`,
  vents: "Vent à poser",
  tourner: ["Tourner le vent vers la gauche", "Tourner le vent vers la droite"],
  annuler: "Annuler",
  partir: "Poser et partir",
  rester: (gain: number) => `Poser et rester\u00a0: élan +${gain} au plus`,
  listes: "Choisir dans une liste",
  choisir: "Choisir…",
  destination: "Destination",
  option: (ou: string, cout: number) => `${ou}, coût ${cout}`,
  yAller: "Y aller",
  /** Où couper un nom long si la police est trop large pour son bouton. */
  nomCourt: { tourbillon: "Tour\u00adbillon" } as Partial<Record<Tuile, string>>,
  equipage: (nom: string, points: number, elan: number, max: number) => `${nom}, points : ${points}, élan : ${elan} sur ${max}`,
  points: "pts",
  elan: "élan",
  gain: (points: number) => `+${points} pt${points > 1 ? "s" : ""}`,
  elanGagne: (gain: number) => `élan +${gain}`,
  /** Sur sa propre fiche, à côté de sa forme ; le tableau des scores relie chaque forme à son nom. */
  moi: "Vous",
  sansRelief: "Le plateau en relief ne peut pas s'afficher ici. Le plateau à plat donne les mêmes informations.",
  mots: "Le plateau en mots",
  balises: (noms: string) => `balises : ${noms}`,
  liaisons: "Liaisons",
  aucuneLiaison: "Aucune liaison.",
  derniere: "Le contour clair marque le dernier vent posé.",
  relief: "Plateau en relief",
  plat: "Plateau à plat",
  etapes: [
    ["Posez un vent", "Sur une case de ciel, dans le sens de votre choix."],
    ["Laissez-vous porter", "Dans le sens du vent, avancer ne coûte rien."],
    ["Reliez les îles", "Chaque balise et chaque île reliée rapportent des points."],
  ] as [string, string][],
};

const en: typeof fr = {
  consigne: {
    pose: "Choose a wind, then tap the sky space to place it on.",
    depart: "Tap where to go: the number is the momentum it costs. Or stay.",
    suite: "Go further, or confirm.",
    bloque: "No space within reach. Stay here to get momentum back.",
    arrete: "The route ends here. Confirm, or undo.",
    loin: "You do not have enough momentum to reach that space.",
    refusee: {
      port: "The Harbour takes no wind. Tap a lit space.",
      ile: "An island takes no wind. Tap a lit space.",
      equipage: "A crew is on this space. Tap a lit space.",
      recente: "A wind was just placed here: this space waits one turn. Tap a lit space.",
    },
  },
  bilan: (cout, reste, points, gain) => `Cost ${cout}, momentum left ${reste}. Points: ${points}${gain > 0 ? ` (+${gain})` : ""}.`,
  vents: "Wind to place",
  tourner: ["Turn the wind left", "Turn the wind right"],
  annuler: "Undo",
  partir: "Place and go",
  rester: (gain) => `Place and stay: up to +${gain} momentum`,
  listes: "Choose from a list",
  choisir: "Choose…",
  destination: "Destination",
  option: (ou, cout) => `${ou}, cost ${cout}`,
  yAller: "Go there",
  nomCourt: { tourbillon: "Whirl\u00adwind" },
  equipage: (nom, points, elan, max) => `${nom}, points: ${points}, momentum: ${elan} of ${max}`,
  elan: "momentum",
  points: "pts",
  gain: (points) => `+${points} pt${points > 1 ? "s" : ""}`,
  elanGagne: (gain) => `momentum +${gain}`,
  moi: "You",
  sansRelief: "The 3D board cannot be shown here. The flat board gives the same information.",
  mots: "The board in words",
  balises: (noms) => `beacons: ${noms}`,
  liaisons: "Links",
  aucuneLiaison: "No link.",
  derniere: "The pale outline marks the last wind placed.",
  relief: "3D board",
  plat: "Flat board",
  etapes: [
    ["Place a wind", "On a sky space, facing the way you choose."],
    ["Ride it", "Moving along the wind costs nothing."],
    ["Link the islands", "Every beacon and every linked island earns points."],
  ],
};

export type TextesPlateau = typeof fr;
export const TEXTES_PLATEAU: Record<Langue, TextesPlateau> = { fr, en };
