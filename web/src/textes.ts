/** Tous les textes de la page. Aucun nombre des règles ici : ils sont lus dans la partie. */
import type { Case, Dir, Evenement, Langue, Origine, Tuile, Vue } from "./contrat.ts";
import { lettreDe } from "./vue.ts";

/** Nom du jeu, écrit ici seulement : titres, clés de stockage et chemin public en viennent. */
export const NOM = "Rafalune";
export const SLUG = NOM.toLowerCase();

const fr = {
  titre: NOM,
  accroche: "Posez des vents, reliez les îles. Un jeu de plateau au tour par tour, seul ou de 2 à 4.",
  chargement: "Chargement…",
  accueil: "Accueil",
  equipage: "Votre équipage",
  auHasard: "Au hasard",
  seul: "Jouer seul",
  niveau: "Automate",
  facile: "Facile",
  normal: "Normal",
  jouer: "Jouer",
  guidee: "Partie guidée",
  guideeAide: "Quelques tours expliqués, puis la partie continue contre l'automate facile.",
  aPlusieurs: "Jouer à plusieurs",
  creer: "Créer un salon",
  creerAide: "Vous recevez un code et un lien à envoyer aux autres.",
  code: "Code du salon",
  rejoindre: "Rejoindre",
  codeInvalide: "Un code a 6 lettres ou chiffres.",
  reprendrePartie: "Reprendre ma dernière partie",
  salon: "Salon",
  invitation: "Lien d'invitation",
  copier: "Copier le lien",
  copie: "Lien copié.",
  aCopier: "Copie impossible ici : le lien est sélectionné, copiez-le.",
  joueurs: "Joueurs",
  vous: "vous",
  absent: "absent",
  automate: "automate",
  attendreAutres: "Il faut au moins deux joueurs pour commencer.",
  attendreCreateur: "La personne qui a créé le salon lancera la partie.",
  lancer: "Lancer la partie",
  tour: (n: number, total: number) => `Tour ${n} sur ${total}.`,
  aVous: "À vous de jouer.",
  aLui: (nom: string) => `Au tour de : ${nom}.`,
  reste: (s: number) => `Reste ${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s`,
  bientot: "Il ne reste que quelques secondes.",
  scores: "Scores",
  colonnes: ["Équipage", "Points", "dont ba\u00adlises", "dont liai\u00adsons", "Élan", "Case"],
  remplace: "L'automate joue à votre place.",
  reprendre: "Reprendre ma place",
  journal: "Derniers coups",
  liaison: {
    ouverture: "Connexion…",
    coupee: "Connexion perdue. Nouvel essai dans un instant ; votre place est gardée.",
    pleine: "Le serveur est plein ou en panne. Nouvel essai dans un instant.",
    essayer: "Réessayer maintenant",
    rouvrir: "Jouer dans cette page",
  },
  coupEnvoye: "Coup envoyé…",
  fini: "Partie finie",
  gagne: "Vous avez gagné !",
  gagnant: (noms: string[]) => (noms.length > 1 ? `Victoire partagée : ${noms.join(", ")}.` : `Victoire de : ${noms[0]}.`),
  /** Pourquoi, à égalité de points, la victoire revient à l'un ou se partage. */
  departage: {
    balises: (points: number, plus: number, moins: number) => `Égalité à ${points} points\u00a0: le nombre de balises départage, ${plus} contre ${moins}.`,
    elan: (points: number, plus: number, moins: number) => `Égalité à ${points} points, avec autant de balises\u00a0: l'élan restant départage, ${plus} contre ${moins}.`,
    parfaite: "Mêmes points, mêmes balises et même élan\u00a0: rien ne les départage.",
  },
  rejouer: "Rejouer",
  vraiePartie: "Jouer une vraie partie",
  nouveauSalon: "Nouveau salon",
  revoir: "Revoir la partie",
  lienRelecture: "Lien de la relecture",
  relecture: "Relecture",
  expire: (jour: string) => `Visible jusqu'au ${jour}.`,
  debut: "Début",
  precedent: "Coup précédent",
  suivant: "Coup suivant",
  dernier: "Fin",
  etape: (n: number, total: number) => (n ? `Coup ${n} sur ${total}` : "Avant le premier coup"),
  preuve: "Vérification",
  preuveTexte: "Le serveur vient de rejouer toute la partie à partir de sa graine et retrouve le même résultat.",
  graine: "Graine",
  empreinte: "Empreinte finale",
  port: "Port",
  ile: (lettre: string) => `île ${lettre}`,
  /** Le même lieu, dans une phrase. */
  leLieu: (lieu: string) => (lieu === "Port" ? "le Port" : lieu.replace(/^île/, "l'île")),
  /** Une case de ciel, située par sa voisine : le plateau n'écrit pas les coordonnées. */
  ciel: (sens: string, lieu: string) => `${/^[eo]/.test(sens) ? "à l'" : "au "}${sens} ${lieu === "Port" ? "du Port" : `de l'${lieu}`}`,
  auCiel: (ou: string) => `le ciel ${ou}`,
  iles: "Îles",
  personne: "aucune balise",
  tuilesPosees: "Tuiles posées",
  aucuneTuile: "Aucune tuile posée.",
  sac: "Tuiles encore dans le sac",
  offre: "Tuiles offertes",
  votreTour: "Votre tour",
  casePose: "Case où la poser",
  tuiles: { brise: "Courant", fourche: "Fourche", tourbillon: "Tourbillon" } satisfies Record<Tuile, string>,
  sensNoms: ["est", "sud-est", "sud-ouest", "ouest", "nord-ouest", "nord-est"],
  vers: (sens: string) => `vers ${/^[eo]/.test(sens) ? "l'" : "le "}${sens}`,
  deuxPoints: "\u00a0: ",
  origines: { joueur: "", defaut: " (absence, coup par défaut)", automate: " (automate)" } satisfies Record<Origine, string>,
  phrases: {
    conserve: (gain: number) => `reste sur place, élan +${gain}`,
    va: (ou: string) => `rejoint ${ou}`,
    gain: (points: number, ou: string) => `+${points} sur ${ou}`,
    partage: (nom: string, points: number) => `${nom} +${points}`,
    liaison: (a: string, b: string) => `relie ${a} et ${b}`,
    pose: (tuile: string, ou: string) => `Vent posé : ${tuile}, ${ou}`,
  },
  guide: {
    passer: "Passer l'explication",
    versLePort: (ile: string) => `Posez le Courant sur la case marquée, vers l'est. Allez ensuite à l'île ${ile} : vous y laissez une balise et vous la reliez au Port.`,
    plusLoin: (ile: string, de: string) => `Posez le Courant sur la case marquée, vers le sud-ouest, puis allez à l'île ${ile}. Reliée à l'île ${de} et au Port, elle agrandit votre groupe.`,
    partage: (ile: string, points: number) => `L'autre équipage a rejoint l'île ${ile}, où vous avez une balise : vous gagnez ${points} point${points > 1 ? "s" : ""}.`,
    sansElan: "Vous n'avez plus d'élan : posez un vent et restez ici pour en reprendre.",
    autresVents: "La Fourche souffle dans deux directions voisines, le Tourbillon dans toutes. Quitter une case sans vent coûte de l'élan.",
    chercher: "Choisissez une île sans votre balise et posez un vent qui y mène : avancer dans le sens du vent ne coûte rien.",
  },
  motifs: {
    tuile_absente: "Cette tuile n'est plus dans l'offre.",
    case_interdite: "On ne peut pas poser sur cette case.",
    non_voisine: "Le trajet doit passer d'une case à sa voisine.",
    deja_passee: "Le trajet ne peut pas repasser par une case.",
    sens_interdit: "Le vent interdit ce passage.",
    energie: "Il n'y a pas assez d'élan pour ce trajet.",
    dir_invalide: "Cette direction n'existe pas pour cette tuile.",
    mal_forme: "La page a envoyé un coup que le serveur ne comprend pas. Rechargez-la.",
  } as Record<string, string>,
  refus: {
    reseau: "Le serveur ne répond pas. Vérifiez la connexion, puis réessayez.",
    inconnu: "Ce salon ou cette partie n'existe pas, ou n'existe plus.",
    complet: "Ce salon est complet.",
    deja_lance: "Cette partie a déjà commencé, sans vous.",
    equipage_pris: "Cet équipage vient d'être pris. Choisissez-en un autre.",
    trop_peu: "Il faut au moins deux joueurs pour commencer.",
    pas_createur: "Seule la personne qui a créé le salon peut lancer la partie.",
    debit: "Trop de demandes depuis votre connexion. Attendez un peu, puis réessayez.",
    sature: "Le serveur est plein. Réessayez plus tard.",
    panne: "Le serveur n'a rien pu enregistrer. Réessayez.",
    partie_illisible: "Cette partie ne peut plus être ouverte : les règles du jeu ont changé depuis, ou son enregistrement est abîmé.",
    relecture_incoherente: "Cette relecture est refusée : la partie rejouée ne donne pas le résultat enregistré.",
    perime: "Trop tard : un autre coup a été joué avant le vôtre.",
    hors_tour: "Ce n'est pas votre tour.",
    fini: "La partie est finie.",
    remplacee: "Votre place est ouverte dans une autre page.",
    autre: "Le serveur a refusé cette demande. Rechargez la page.",
  } as Record<string, string>,
};

const en: typeof fr = {
  titre: NOM,
  accroche: "Place winds, link islands. A turn-based board game, alone or with 2 to 4 players.",
  chargement: "Loading…",
  accueil: "Home",
  equipage: "Your crew",
  auHasard: "Random",
  seul: "Play alone",
  niveau: "Computer player",
  facile: "Easy",
  normal: "Normal",
  jouer: "Play",
  guidee: "Guided game",
  guideeAide: "A few turns explained, then the game goes on against the easy computer player.",
  aPlusieurs: "Play with others",
  creer: "Create a room",
  creerAide: "You get a code and a link to send to the others.",
  code: "Room code",
  rejoindre: "Join",
  codeInvalide: "A code has 6 letters or digits.",
  reprendrePartie: "Back to my last game",
  salon: "Room",
  invitation: "Invitation link",
  copier: "Copy link",
  copie: "Link copied.",
  aCopier: "Copying is blocked here: the link is selected, copy it.",
  joueurs: "Players",
  vous: "you",
  absent: "away",
  automate: "computer",
  attendreAutres: "At least two players are needed to start.",
  attendreCreateur: "The person who created the room will start the game.",
  lancer: "Start the game",
  tour: (n, total) => `Turn ${n} of ${total}.`,
  aVous: "Your turn.",
  aLui: (nom) => `Now playing: ${nom}.`,
  reste: (s) => `Time left: ${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s`,
  bientot: "Only a few seconds left.",
  scores: "Scores",
  colonnes: ["Crew", "Points", "from bea\u00adcons", "from links", "Mo\u00admen\u00adtum", "Space"],
  remplace: "The computer is playing for you.",
  reprendre: "Take my seat back",
  journal: "Latest moves",
  liaison: {
    ouverture: "Connecting…",
    coupee: "Connection lost. Trying again in a moment; your seat is kept.",
    pleine: "The server is full or down. Trying again in a moment.",
    essayer: "Try again now",
    rouvrir: "Play on this page",
  },
  coupEnvoye: "Move sent…",
  fini: "Game over",
  gagne: "You won!",
  gagnant: (noms) => (noms.length > 1 ? `Shared win: ${noms.join(", ")}.` : `Winner: ${noms[0]}.`),
  departage: {
    balises: (points, plus, moins) => `Tied at ${points} points: the number of beacons decides, ${plus} to ${moins}.`,
    elan: (points, plus, moins) => `Tied at ${points} points, with as many beacons: the momentum left decides, ${plus} to ${moins}.`,
    parfaite: "Same points, same beacons and same momentum: nothing separates them.",
  },
  rejouer: "Play again",
  vraiePartie: "Play a real game",
  nouveauSalon: "New room",
  revoir: "Watch the replay",
  lienRelecture: "Replay link",
  relecture: "Replay",
  expire: (jour) => `Available until ${jour}.`,
  debut: "Start",
  precedent: "Previous move",
  suivant: "Next move",
  dernier: "End",
  etape: (n, total) => (n ? `Move ${n} of ${total}` : "Before the first move"),
  preuve: "Check",
  preuveTexte: "The server has just replayed the whole game from its seed and found the same result.",
  graine: "Seed",
  empreinte: "Final fingerprint",
  port: "Harbour",
  ile: (lettre) => `island ${lettre}`,
  leLieu: (lieu) => (lieu === "Harbour" ? "the Harbour" : lieu),
  ciel: (sens, lieu) => `${sens} of ${lieu === "Harbour" ? "the Harbour" : lieu}`,
  auCiel: (ou) => `the sky ${ou}`,
  iles: "Islands",
  personne: "no beacon",
  tuilesPosees: "Tiles on the board",
  aucuneTuile: "No tile on the board.",
  sac: "Tiles left in the bag",
  offre: "Tiles on offer",
  votreTour: "Your turn",
  casePose: "Where to place it",
  tuiles: { brise: "Current", fourche: "Fork", tourbillon: "Whirlwind" },
  sensNoms: ["east", "south-east", "south-west", "west", "north-west", "north-east"],
  vers: (sens) => `towards ${sens}`,
  deuxPoints: ": ",
  origines: { joueur: "", defaut: " (away, default move)", automate: " (computer)" },
  phrases: {
    conserve: (gain) => `stays put, momentum +${gain}`,
    va: (ou) => `goes to ${ou}`,
    gain: (points, ou) => `+${points} on ${ou}`,
    partage: (nom, points) => `${nom} +${points}`,
    liaison: (a, b) => `links ${a} and ${b}`,
    pose: (tuile, ou) => `Wind placed: ${tuile}, ${ou}`,
  },
  guide: {
    passer: "Skip the explanation",
    versLePort: (ile) => `Place the Current on the marked space, towards east. Then go to island ${ile}: you leave a beacon there and link it to the Harbour.`,
    plusLoin: (ile, de) => `Place the Current on the marked space, towards south-west, then go to island ${ile}. Linked to island ${de} and the Harbour, it makes your group larger.`,
    partage: (ile, points) => `The other crew reached island ${ile}, where you have a beacon: you earn ${points} point${points > 1 ? "s" : ""}.`,
    sansElan: "You have no momentum left: place a wind and stay here to get some back.",
    autresVents: "The Fork blows in two neighbouring directions, the Whirlwind in all of them. Leaving a space with no wind costs momentum.",
    chercher: "Choose an island without your beacon and place a wind that leads to it: moving along the wind costs nothing.",
  },
  motifs: {
    tuile_absente: "That tile is no longer on offer.",
    case_interdite: "You cannot place a tile there.",
    non_voisine: "A route goes from one space to the next.",
    deja_passee: "A route cannot use the same space twice.",
    sens_interdit: "The wind blocks that way.",
    energie: "Not enough momentum for this route.",
    dir_invalide: "This tile cannot face that way.",
    mal_forme: "The page sent a move the server does not understand. Reload it.",
  },
  refus: {
    reseau: "The server is not answering. Check your connection, then try again.",
    inconnu: "This room or game does not exist, or no longer exists.",
    complet: "This room is full.",
    deja_lance: "This game has already started without you.",
    equipage_pris: "That crew has just been taken. Choose another one.",
    trop_peu: "At least two players are needed to start.",
    pas_createur: "Only the person who created the room can start the game.",
    debit: "Too many requests from your connection. Wait a little, then try again.",
    sature: "The server is full. Try again later.",
    panne: "The server could not save anything. Try again.",
    partie_illisible: "This game can no longer be opened: the rules have changed since, or its record is damaged.",
    relecture_incoherente: "This replay is refused: replaying the game does not give the recorded result.",
    perime: "Too late: another move was played before yours.",
    hors_tour: "It is not your turn.",
    fini: "The game is over.",
    remplacee: "Your seat is open on another page.",
    autre: "The server refused this request. Reload the page.",
  },
};

export type Textes = typeof fr;
export const TEXTES: Record<Langue, Textes> = { fr, en };

export const direRefus = (t: Textes, code: string, motif?: string): string =>
  (motif && t.motifs[motif]) || t.refus[code] || t.refus.autre!;

/** « Port », « île E », ou les coordonnées d'une case de ciel. */
export function direCase(t: Textes, c: Case, iles: Case[]): string {
  if (c[0] === 0 && c[1] === 0) return t.port;
  const lettre = lettreDe(iles, c);
  return lettre ? t.ile(lettre) : `(${c[0]}, ${c[1]})`;
}

/** Où est une case de ciel, d'après le Port ou l'île qu'elle touche. Sur les trois cartes, chaque case de ciel en touche au moins un. */
export function direCiel(t: Textes, c: Case, iles: Case[]): string {
  const voisins: Case[] = [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]];
  const reperes = voisins.map(([q, r], dir) => ({ dir, lieu: direCase(t, [c[0] - q, c[1] - r], iles) })).filter((x) => !x.lieu.startsWith("("));
  reperes.sort((a, b) => Number(b.lieu === t.port) - Number(a.lieu === t.port) || a.lieu.localeCompare(b.lieu));
  return reperes[0] ? t.ciel(t.sensNoms[reperes[0].dir]!, reperes[0].lieu) : direCase(t, c, iles);
}

/** Ce qui donne la victoire à égalité de points ; vide si les points suffisent. Même ordre que le serveur : points, balises, élan. */
export function direDepartage(t: Textes, vue: Vue): string {
  const { gagnants } = vue.fin!;
  const comptes = vue.joueurs.map((j, siege) => ({ siege, points: j.score.total, balises: j.balises.filter((c) => c[0] !== 0 || c[1] !== 0).length, elan: j.energie }));
  const gagnant = comptes[gagnants[0]!]!;
  const egaux = comptes.filter((c) => c.points === gagnant.points && !gagnants.includes(c.siege));
  const memesBalises = egaux.filter((c) => c.balises === gagnant.balises);
  if (memesBalises.length) return t.departage.elan(gagnant.points, gagnant.elan, Math.max(...memesBalises.map((c) => c.elan)));
  if (egaux.length) return t.departage.balises(gagnant.points, gagnant.balises, Math.max(...egaux.map((c) => c.balises)));
  return gagnants.length > 1 ? t.departage.parfaite : "";
}

export const direTuile = (t: Textes, tuile: Tuile, dir: Dir): string =>
  tuile === "tourbillon" ? t.tuiles.tourbillon : `${t.tuiles[tuile]} ${t.vers(t.sensNoms[dir]!)}`;

/** Un coup, lu à voix haute et gardé dans le journal : d'abord les îles et les gains, puis le vent posé. */
export function direCoup(t: Textes, evenements: Evenement[], noms: string[], siege: number, origine: Origine, iles: Case[]): string {
  const faits: string[] = [], partages: string[] = [], liaisons: string[] = [];
  const lieu = (c: Case) => t.leLieu(direCase(t, c, iles));
  const ouVa = (c: Case) => (lieu(c).startsWith("(") ? t.auCiel(direCiel(t, c, iles)) : lieu(c));
  let arrivee: Case | null = null, pose = "";
  for (const e of evenements) {
    if (e.type === "tuile_posee") pose = `${t.phrases.pose(direTuile(t, e.tuile, e.dir), direCiel(t, e.case, iles))}.`;
    else if (e.type === "conserve") faits.push(t.phrases.conserve(e.gain));
    else if (e.type === "pas") arrivee = e.vers;
    else if (e.type === "balise" && e.siege === siege) {
      faits.push(t.phrases.gain(e.points, lieu(e.case)));
      arrivee = null; // déjà dite par son gain
    } else if (e.type === "balise") partages.push(t.phrases.partage(noms[e.siege]!, e.points));
    else if (e.type === "liaison") liaisons.push(t.phrases.liaison(lieu(e.a), lieu(e.b)));
  }
  if (arrivee) faits.push(t.phrases.va(ouVa(arrivee)));
  return `${noms[siege]}${t.origines[origine]}${t.deuxPoints}${[...faits, ...liaisons, ...partages].join(", ")}. ${pose}`;
}
