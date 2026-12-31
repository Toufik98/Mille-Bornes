/** Messages du serveur : voir docs/api.md. La page n'ajoute aucune règle à ces types. */

export type Case = [q: number, r: number];
export type Dir = 0 | 1 | 2 | 3 | 4 | 5;
export type Tuile = "brise" | "fourche" | "tourbillon";
export type Langue = "fr" | "en";
export interface Score { balises: number; liaisons: number; total: number }
export interface Pose { place: number; dir: Dir; case: Case }
export interface Coup { pose: Pose; trajet: Case[] }

export type Evenement =
  | { type: "tuile_posee"; case: Case; tuile: Tuile; dir: Dir; remplacee: { tuile: Tuile; dir: Dir } | null }
  | { type: "conserve"; siege: number; gain: number; energie: number }
  | { type: "pas"; siege: number; de: Case; vers: Case; cout: number; energie: number }
  | { type: "balise"; siege: number; case: Case; points: number }
  | { type: "liaison"; siege: number; a: Case; b: Case }
  | { type: "score"; siege: number; score: Score }
  | { type: "offre"; place: number; tuile: Tuile | null }
  | { type: "tour"; numero: number; siege: number }
  | { type: "fin"; gagnants: number[]; graine: string };

export interface JoueurVu {
  equipage: string; automate: boolean; case: Case; energie: number;
  balises: Case[]; liaisons: [Case, Case][]; score: Score;
}

export interface Vue {
  numero: number; actif: number | null; carte: number; iles: Case[];
  tuiles: { case: Case; tuile: Tuile; dir: Dir }[];
  offre: (Tuile | null)[]; sac: Record<Tuile, number>; poses: Case[];
  joueurs: JoueurVu[];
  fin: { gagnants: number[]; graine: string } | null;
}

/** Nombres de la partie. Ils peuvent changer : la page les lit ici, elle n'en écrit aucun. */
export interface Regles {
  version: number; tours_par_joueur: number; energies: number[]; energie_max: number; gain_conserver: number;
  points_balise: number; points_presence: number; points_ile: number; beneficiaire: "presents" | "arrivant";
}

export type Mode = "salon" | "solo" | "guide";
export type Origine = "joueur" | "defaut" | "automate";

export interface MessageSalon {
  type: "salon"; code: string; mode: Mode; niveau: "facile" | "normal" | null; rang: number; createur: number;
  lance: boolean; places: { rang: number; equipage: string; present: boolean }[];
}
export interface MessageEtat {
  type: "etat"; seq: number; siege: number; regles: Regles; origine: Origine | null; evenements: Evenement[];
  vue: Vue; presents: boolean[]; echeance: number | null; relecture: string | null;
}
export interface MessageApercu {
  type: "apercu"; ref: number; seq: number; cout: number; reste: number; score: Score;
  voisines: { case: Case; cout: number }[]; atteignables: { case: Case; cout: number; par: Case[] }[];
}
export interface MessageRefus { type: "refus"; code: string; motif?: string; coup_id?: string; ref?: number }
export type MessageServeur = MessageSalon | MessageEtat | MessageApercu | MessageRefus;

export interface Etape { seq: number; origine: Origine; coup: Coup; evenements: Evenement[]; vue: Vue }
export interface Relecture {
  id: string; mode: Mode; regles: Regles; graine: string; empreinte: string;
  finie_le: number; expire_le: number; depart: Vue; etapes: Etape[];
}

export const memeCase = (a: Case, b: Case): boolean => a[0] === b[0] && a[1] === b[1];
