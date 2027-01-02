/** Tout ce qui parle au serveur : les demandes HTTP d'avant la partie, puis la connexion de la partie. */
import type { Case, Coup, MessageApercu, MessageEtat, MessageRefus, MessageSalon, MessageServeur, Mode, Pose, Relecture } from "./contrat.ts";
import { auHasard, type Memoire } from "./memoire.ts";

/** Sans nouvelles pendant ce temps alors qu'une réponse est due, la connexion est tenue pour morte. */
const PATIENCE = 10_000;
/** Aucun tour ne dure autant : une échéance plus longue ne doit pas laisser la page attendre sans fin. */
const TOUR_MAX = 600_000;

// --- Avant la partie ----------------------------------------------------------

export interface Place { code: string; mode: Mode; rang: number; equipage: string; lance: boolean }
export interface NomEquipage { id: string; fr: string; en: string }

/** Refus de l'API ; `reseau` quand le serveur n'a pas répondu comme prévu. */
export class Refus extends Error {
  readonly code: string;
  readonly libres: string[] | null;
  constructor(code: string, libres: string[] | null = null) {
    super(code);
    this.code = code;
    this.libres = libres;
  }
}

async function demander<T>(chemin: string, corps?: object): Promise<T> {
  let reponse: Response;
  let lu: unknown;
  try {
    reponse = await fetch(new URL(`api/v1/${chemin}`, document.baseURI), {
      signal: AbortSignal.timeout(PATIENCE),
      ...(corps && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corps) }),
    });
    lu = await reponse.json();
  } catch {
    throw new Refus("reseau");
  }
  if (reponse.ok) return lu as T;
  const detail = (lu as { detail?: { code?: unknown; libres?: string[] } }).detail;
  throw typeof detail?.code === "string" ? new Refus(detail.code, detail.libres ?? null) : new Refus("reseau");
}

export const lireEquipages = () => demander<NomEquipage[]>("equipages");
export const creerPartie = (demande: { mode: Mode; jeton: string; equipage: string | null; niveau?: string }) =>
  demander<Place>("salons", demande);
export const prendrePlace = (code: string, jeton: string, equipage: string | null) =>
  demander<Place>(`salons/${encodeURIComponent(code)}/sieges`, { jeton, equipage });
export const lancerPartie = (code: string, jeton: string) =>
  demander<Place>(`salons/${encodeURIComponent(code)}/lancement`, { jeton });
export const lireRelecture = (id: string) => demander<Relecture>(`relectures/${encodeURIComponent(id)}`);

export function adresseDeLaPartie(code: string, base: string): string {
  const adresse = new URL(`api/v1/salons/${encodeURIComponent(code)}/ws`, base);
  adresse.protocol = adresse.protocol === "https:" ? "wss:" : "ws:";
  return adresse.href;
}

// --- La partie ----------------------------------------------------------------

/** `coupee` : la page réessaie seule. `finie` : elle n'essaie plus, `raison` dit pourquoi. */
export type EtatLiaison =
  | { sorte: "ouverture" }
  | { sorte: "ouverte" }
  | { sorte: "coupee"; dans: number; raison: string | null }
  | { sorte: "finie"; raison: string };

export interface Suivi {
  salon(message: MessageSalon): void;
  etat(message: MessageEtat): void;
  /** Refus d'un coup ou d'une reprise ; ceux d'un aperçu vont à qui l'a demandé. */
  refus(message: MessageRefus): void;
  liaison(etat: EtatLiaison): void;
}

export type ReponseApercu = MessageApercu | MessageRefus;

type Socket = Pick<WebSocket, "send" | "close" | "onopen" | "onmessage" | "onclose">;
/** Remplacé dans les essais. */
export interface Moyens {
  socket(): Socket;
  minuterie(ms: number, action: () => void): () => void;
  hasard(): number;
}

export const moyensDuNavigateur = (code: string): Moyens => ({
  socket: () => new WebSocket(adresseDeLaPartie(code, document.baseURI)),
  minuterie(ms, action) {
    const id = setTimeout(action, ms);
    return () => clearTimeout(id);
  },
  hasard: Math.random,
});

const DELAIS = [500, 1000, 2000, 4000, 8000, 15_000];
/** Le serveur a dit qu'il était plein ou en panne : ne pas insister. */
const DELAI_PLEIN = 5000;
const REMPLACEE = 4001;
/** Refus après lesquels le même coup peut encore passer. */
const PASSAGERS = new Set(["debit", "panne"]);

interface CoupEnvoye { v: 1; type: "coup"; coup_id: string; seq: number; coup: Coup }

interface DemandeApercu { seq: number; pose: Pose; trajet: Case[]; rendre: (r: ReponseApercu | null) => void }

export class Liaison {
  readonly #code: string;
  readonly #jeton: string;
  readonly #suivi: Suivi;
  readonly #moyens: Moyens;
  readonly #memoire: Memoire;
  #socket: Socket | null = null;
  #entree = false;
  #arretee = false;
  #essais = 0;
  /** Dernier refus reçu : il explique la fermeture qui suit. */
  #refus: string | null = null;
  #coup: CoupEnvoye | null;
  /** Le coup est parti sur la connexion actuelle. */
  #coupParti = false;
  #ref = 0;
  #apercuEnVol: DemandeApercu & { ref: number } | null = null;
  #apercuSuivant: DemandeApercu | null = null;
  #apercuFreine = false;
  #annulerRetour = () => {};
  #annulerAttente = () => {};
  #annulerRenvoi = () => {};

  constructor(code: string, jeton: string, suivi: Suivi, memoire: Memoire, moyens: Moyens = moyensDuNavigateur(code)) {
    this.#code = code;
    this.#jeton = jeton;
    this.#suivi = suivi;
    this.#memoire = memoire;
    this.#moyens = moyens;
    this.#coup = this.#relireCoup();
  }

  // --- Connexion ---

  ouvrir(): void {
    this.#annulerRetour();
    if (this.#arretee || this.#socket) return;
    this.#suivi.liaison({ sorte: "ouverture" });
    const socket = this.#moyens.socket();
    this.#socket = socket;
    this.#entree = false;
    this.#coupParti = false;
    this.#refus = null;
    this.#attendreReponse();
    socket.onopen = () => socket.send(JSON.stringify({ v: 1, type: "entrer", jeton: this.#jeton }));
    socket.onmessage = (e) => {
      if (this.#socket === socket) this.#recevoir(JSON.parse(e.data as string) as MessageServeur);
    };
    socket.onclose = (e) => {
      if (this.#socket === socket) this.#couper(e.code, e.reason);
    };
  }

  /** Quitte la partie : plus aucun message, plus aucun essai. */
  fermer(): void {
    this.#arretee = true;
    const socket = this.#socket;
    this.#socket = null;
    this.#oublierAttentes();
    this.#annulerRetour();
    socket?.close();
  }

  /** Tout de suite, sans attendre le prochain essai : le réseau revient, ou la personne le demande. */
  reessayer(): void {
    if (this.#arretee) {
      this.#arretee = false;
      this.#essais = 0;
    }
    this.ouvrir();
  }

  #oublierAttentes(): void {
    this.#annulerAttente();
    this.#annulerRenvoi();
    this.#oublierApercus();
  }

  #couper(code: number, raison: string): void {
    this.#socket = null;
    this.#entree = false;
    this.#oublierAttentes();
    const refus = this.#refus;
    if (code === REMPLACEE || code === 1009 || (code === 1008 && raison !== "entree")) {
      this.#arretee = true;
      this.#suivi.liaison({ sorte: "finie", raison: code === REMPLACEE ? "remplacee" : refus ?? (raison || "inconnu") });
      return;
    }
    let dans = DELAIS[Math.min(this.#essais, DELAIS.length - 1)]!;
    if (code === 1013) dans = Math.max(dans, DELAI_PLEIN);
    // Un écart au hasard : après un redémarrage, toutes les pages ne reviennent pas ensemble.
    dans = Math.round(dans * (0.75 + this.#moyens.hasard() / 2));
    this.#essais++;
    this.#annulerRetour = this.#moyens.minuterie(dans, () => this.ouvrir());
    this.#suivi.liaison({ sorte: "coupee", dans, raison: code === 1013 ? refus ?? "sature" : null });
  }

  /** Une réponse est due : passé ce délai, le réseau est tombé sans que le navigateur le dise. */
  #attendreReponse(ms = PATIENCE): void {
    this.#annulerAttente();
    this.#annulerAttente = this.#moyens.minuterie(ms, () => {
      const socket = this.#socket;
      if (!socket) return;
      this.#couper(1006, "");
      socket.close();
    });
  }

  #envoyer(message: object): void {
    this.#socket?.send(JSON.stringify({ v: 1, ...message }));
  }

  // --- Réception ---

  #recevoir(message: MessageServeur): void {
    if (message.type === "refus") return this.#recevoirRefus(message);
    if (message.type === "apercu") return this.#rendreApercu(message);
    this.#annulerAttente();
    if (!this.#entree) {
      this.#entree = true;
      this.#essais = 0;
      this.#suivi.liaison({ sorte: "ouverte" });
    }
    if (message.type === "salon") {
      if (message.lance) this.#attendreReponse(); // l'état suit
      this.#suivi.salon(message);
      return;
    }
    if (this.#apercuEnVol && this.#apercuEnVol.seq !== message.seq) this.#oublierApercus();
    if (this.#coup) {
      // Après une coupure, renvoyer même si la partie a avancé : la réponse dit si ce coup a compté.
      if (!this.#coupParti) this.#envoyerCoup();
      else if (message.seq > this.#coup.seq) this.#oublierCoup();
      else this.#attendreReponse();
    }
    // Le prochain coup, joué ou par défaut, arrive au plus tard après l'échéance.
    const { echeance } = message;
    // Une comparaison, pas Math.min : c'est la borne que CodeQL sait reconnaître.
    if (!this.#coup && echeance !== null) this.#attendreReponse((echeance < TOUR_MAX ? echeance : TOUR_MAX) + PATIENCE);
    this.#suivi.etat(message);
  }

  #recevoirRefus(refus: MessageRefus): void {
    this.#refus = refus.code;
    if (refus.ref !== undefined) return this.#rendreApercu(refus);
    if (refus.coup_id !== undefined && refus.coup_id === this.#coup?.coup_id) {
      if (PASSAGERS.has(refus.code)) {
        this.#annulerAttente();
        this.#annulerRenvoi = this.#moyens.minuterie(refus.code === "panne" ? 3000 : 1000, () => this.#envoyerCoup());
      } else {
        this.#annulerAttente();
        this.#oublierCoup();
      }
    }
    if (this.#entree) this.#suivi.refus(refus);
  }

  // --- Coup ---

  /** Coup envoyé dont on ne sait pas encore s'il a compté. */
  get coupEnAttente(): boolean {
    return this.#coup !== null;
  }

  /** Joue. Le même message sera renvoyé, avec le même identifiant, jusqu'à la réponse. */
  jouer(coup: Coup, seq: number): void {
    if (this.#coup) return;
    this.#coup = { v: 1, type: "coup", coup_id: auHasard(12), seq, coup };
    this.#memoire.ecrire(`coup.${this.#code}`, JSON.stringify(this.#coup));
    if (this.#entree) this.#envoyerCoup();
  }

  reprendre(): void {
    if (!this.#entree) return;
    this.#envoyer({ type: "reprendre" });
    this.#attendreReponse();
  }

  #envoyerCoup(): void {
    if (!this.#coup || !this.#entree) return;
    this.#coupParti = true;
    this.#envoyer(this.#coup);
    this.#attendreReponse();
  }

  #oublierCoup(): void {
    this.#annulerRenvoi();
    this.#coup = null;
    this.#memoire.effacer(`coup.${this.#code}`);
  }

  #relireCoup(): CoupEnvoye | null {
    try {
      const garde = JSON.parse(this.#memoire.lire(`coup.${this.#code}`) ?? "null") as CoupEnvoye | null;
      return garde && garde.type === "coup" ? garde : null;
    } catch {
      return null;
    }
  }

  // --- Aperçu : une demande en vol, et seulement la dernière en attente ---

  /** Rend la réponse, ou null si une demande plus récente, un coup ou une coupure l'a remplacée. */
  apercu(pose: Pose, trajet: Case[], seq: number): Promise<ReponseApercu | null> {
    return new Promise((rendre) => {
      this.#apercuSuivant?.rendre(null);
      this.#apercuSuivant = { seq, pose, trajet, rendre };
      this.#envoyerApercu();
    });
  }

  #envoyerApercu(): void {
    const suivant = this.#apercuSuivant;
    if (!suivant || this.#apercuEnVol || this.#apercuFreine) return;
    this.#apercuSuivant = null;
    if (!this.#entree) return suivant.rendre(null);
    const ref = ++this.#ref;
    this.#apercuEnVol = { ...suivant, ref };
    this.#envoyer({ type: "apercu", ref, seq: suivant.seq, pose: suivant.pose, trajet: suivant.trajet });
  }

  #rendreApercu(reponse: ReponseApercu): void {
    const enVol = this.#apercuEnVol;
    if (!enVol || reponse.ref !== enVol.ref) return;
    this.#apercuEnVol = null;
    if (reponse.type === "refus" && reponse.code === "debit") {
      if (this.#apercuSuivant) enVol.rendre(null);
      else this.#apercuSuivant = enVol;
      this.#apercuFreine = true;
      this.#moyens.minuterie(400, () => {
        this.#apercuFreine = false;
        this.#envoyerApercu();
      });
      return;
    }
    enVol.rendre(this.#apercuSuivant ? null : reponse);
    this.#envoyerApercu();
  }

  #oublierApercus(): void {
    const abandonnes = [this.#apercuEnVol, this.#apercuSuivant];
    this.#apercuEnVol = this.#apercuSuivant = null;
    for (const a of abandonnes) a?.rendre(null);
  }
}
