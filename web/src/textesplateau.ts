/** Textes du plateau, du composeur et du premier écran. Aucun nombre des règles ici : ils sont lus dans la partie. */
import type { Langue } from "./contrat.ts";

const fr = {
  consigne: {
    pose: "Choisissez un vent, puis touchez la case de ciel où le poser.",
    depart: "Touchez où aller : le chiffre est l'élan dépensé. Ou restez ici.",
    suite: "Continuez plus loin, ou validez.",
    bloque: "Aucune case à portée. Restez ici pour reprendre de l'élan.",
    arrete: "Le trajet s'arrête là. Validez, ou annulez.",
    loin: "Cette case est hors de portée avec votre élan.",
    poseInterdite: "On ne peut pas poser de vent ici. Touchez une case éclairée.",
  },
  bilan: (cout: number, reste: number, points: number, gain: number) =>
    `Coût ${cout}, élan restant ${reste}. Points : ${points}${gain > 0 ? ` (+${gain})` : ""}.`,
  vents: "Vent à poser",
  tourner: ["Tourner le vent vers la gauche", "Tourner le vent vers la droite"],
  annuler: "Annuler",
  partir: "Poser et partir",
  rester: (gain: number) => `Poser et rester : élan +${gain} au plus`,
  listes: "Choisir dans une liste",
  choisir: "Choisir…",
  destination: "Destination",
  ile: "île",
  option: (ou: string, cout: number) => `${ou}, coût ${cout}`,
  yAller: "Y aller",
  equipage: (nom: string, points: number, elan: number, max: number) => `${nom}, points : ${points}, élan : ${elan} sur ${max}`,
  points: "pts",
  mots: "Le plateau en mots",
  balises: (noms: string) => `balises : ${noms}`,
  liaisons: "Liaisons",
  aucuneLiaison: "Aucune liaison.",
  derniere: "Le cercle clair marque le dernier vent posé.",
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
    poseInterdite: "You cannot place a wind here. Tap a lit space.",
  },
  bilan: (cout, reste, points, gain) => `Cost ${cout}, momentum left ${reste}. Points: ${points}${gain > 0 ? ` (+${gain})` : ""}.`,
  vents: "Wind to place",
  tourner: ["Turn the wind left", "Turn the wind right"],
  annuler: "Undo",
  partir: "Place and go",
  rester: (gain) => `Place and stay: momentum +${gain} at most`,
  listes: "Choose from a list",
  choisir: "Choose…",
  destination: "Destination",
  ile: "island",
  option: (ou, cout) => `${ou}, cost ${cout}`,
  yAller: "Go there",
  equipage: (nom, points, elan, max) => `${nom}, points: ${points}, momentum: ${elan} of ${max}`,
  points: "pts",
  mots: "The board in words",
  balises: (noms) => `beacons: ${noms}`,
  liaisons: "Links",
  aucuneLiaison: "No link.",
  derniere: "The pale ring marks the last wind placed.",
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
