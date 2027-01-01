/** Ce que le navigateur garde : le jeton, les salons où l'on a une place, les coups non confirmés. */
import { SLUG } from "./textes.ts";

export interface Memoire {
  lire(cle: string): string | null;
  ecrire(cle: string, valeur: string): void;
  effacer(cle: string): void;
}

const PREFIXE = `${SLUG}.`;
const SALONS_GARDES = 20;

/** localStorage, ou à défaut (navigation privée stricte, quota) la mémoire de la page. */
export function memoireDuNavigateur(): Memoire {
  const secours = new Map<string, string>();
  return {
    lire(cle) {
      try { return localStorage.getItem(PREFIXE + cle) ?? secours.get(cle) ?? null; } catch { return secours.get(cle) ?? null; }
    },
    ecrire(cle, valeur) {
      try { localStorage.setItem(PREFIXE + cle, valeur); } catch { secours.set(cle, valeur); }
    },
    effacer(cle) {
      secours.delete(cle);
      try { localStorage.removeItem(PREFIXE + cle); } catch { /* rien n'y était gardé */ }
    },
  };
}

/** Nombre au hasard de `octets` octets, en hexadécimal. */
export function auHasard(octets: number): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(octets)), (o) => o.toString(16).padStart(2, "0")).join("");
}

/** Jeton de 128 bits de ce navigateur, tiré à la première visite. */
export function monJeton(memoire: Memoire): string {
  let jeton = memoire.lire("jeton");
  if (!jeton || !/^[0-9a-f]{32}$/.test(jeton)) {
    jeton = auHasard(16);
    memoire.ecrire("jeton", jeton);
  }
  return jeton;
}

const salons = (memoire: Memoire): string[] => (memoire.lire("salons") ?? "").split(" ").filter(Boolean);

/** Ce navigateur a-t-il une place dans ce salon ? Le serveur reste seul juge. */
export const aUnePlace = (memoire: Memoire, code: string): boolean => salons(memoire).includes(code);

export function noterPlace(memoire: Memoire, code: string): void {
  memoire.ecrire("salons", [code, ...salons(memoire).filter((c) => c !== code)].slice(0, SALONS_GARDES).join(" "));
}

export function oublierPlace(memoire: Memoire, code: string): void {
  memoire.ecrire("salons", salons(memoire).filter((c) => c !== code).join(" "));
  memoire.effacer(`coup.${code}`);
  if (memoire.lire("guide") === code) memoire.effacer("guide");
}
