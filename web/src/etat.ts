/** Dernier état reçu. Chaque message remplace le précédent : le serveur envoie toujours la vue entière. */
import type { MessageEtat, MessageSalon } from "./contrat.ts";

export class Etat {
  salon: MessageSalon | null = null;
  partie: MessageEtat | null = null;
  readonly #maintenant: () => number;
  #fin: number | null = null;

  /** `maintenant` : horloge qui ne recule jamais, propre à la page. */
  constructor(maintenant: () => number = () => performance.now()) {
    this.#maintenant = maintenant;
  }

  recevoirSalon(message: MessageSalon): void {
    this.salon = message;
  }

  /** Vrai si un coup vient d'être joué, faux si seule une présence ou la tenue d'un siège a changé. */
  recevoir(message: MessageEtat): boolean {
    this.partie = message;
    // Le serveur donne une durée, pas une heure : l'horloge de l'appareil peut être fausse.
    this.#fin = message.echeance === null ? null : this.#maintenant() + message.echeance;
    return message.origine !== null;
  }

  /** Millisecondes restantes, jamais négatives ; null quand le tour n'est pas limité. */
  get reste(): number | null {
    return this.#fin === null ? null : Math.max(0, this.#fin - this.#maintenant());
  }

  get aMoi(): boolean {
    return this.partie !== null && this.partie.vue.actif === this.partie.siege;
  }

  /** L'automate tient ma place : je peux la reprendre. */
  get remplace(): boolean {
    const p = this.partie;
    return p !== null && p.vue.fin === null && p.vue.joueurs[p.siege]?.automate === true;
  }
}
