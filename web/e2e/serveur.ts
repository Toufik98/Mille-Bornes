/** Serveur écrit d'avance : il envoie les états voulus, à l'instant voulu. Pour ce qu'une vraie partie ne montre pas à coup sûr. */
import type { Page, WebSocketRoute } from "@playwright/test";
import type { Case, Evenement, JoueurVu, MessageEtat, MessageSalon, Mode, Origine, Vue } from "../src/contrat.ts";
import { SLUG } from "../src/textes.ts";

const CODE = "ABC234";
export const ILES: Case[] = [[3, 0], [1, 2], [-1, 3], [-2, 2], [-3, 0], [-1, -2], [1, -3], [2, -2]];
const REGLES = { version: 1, tours_par_joueur: 8, energies: [3, 3], energie_max: 6, gain_conserver: 2, points_balise: 3, points_presence: 1, points_ile: 2, beneficiaire: "presents" as const };

export const joueur = (equipage: string, total = 0, plus: Partial<JoueurVu> = {}): JoueurVu =>
  ({ equipage, automate: false, case: [0, 0], energie: 3, balises: [[0, 0]], liaisons: [], score: { balises: total, liaisons: 0, total }, ...plus });
export const vue = (numero: number, joueurs: JoueurVu[], plus: Partial<Vue> = {}): Vue =>
  ({ numero, actif: (numero - 1) % joueurs.length, carte: 1, iles: ILES, tuiles: [], offre: ["brise", "fourche", "tourbillon"], sac: { brise: 9, fourche: 6, tourbillon: 3 }, poses: [[1, 0], [0, 1]], joueurs, fin: null, ...plus });

/** Un trajet tout droit depuis le Port, qui finit sur une île avec sa balise. */
export const trajet = (siege: number, cases: Case[], points: number): Evenement[] => [
  { type: "tuile_posee", case: cases[0]!, tuile: "brise", dir: 0, remplacee: null },
  ...cases.map((vers, i): Evenement => ({ type: "pas", siege, de: cases[i - 1] ?? [0, 0], vers, cout: 0, energie: 1 })),
  { type: "balise", siege, case: cases.at(-1)!, points },
];

export interface Serveur {
  etat(seq: number, vue: Vue, origine?: Origine | null, evenements?: Evenement[], plus?: Partial<MessageEtat>): void;
  couper(): void;
  /** Coups reçus de la page. */
  coups: unknown[];
  /** Appelé à chaque entrée : ce que le serveur répond. */
  accueil: () => void;
}

/** Ouvre une place déjà prise, siège 0. `depart` : premier état envoyé. */
export async function ouvrirPlace(page: Page, langue: "fr" | "en", depart: Vue, mode: Mode = "solo"): Promise<Serveur> {
  let socket: WebSocketRoute;
  const envoyer = (message: object) => socket.send(JSON.stringify(message));
  const serveur: Serveur = {
    coups: [],
    accueil: () => serveur.etat(0, depart),
    couper: () => void socket.close({ code: 1012 }),
    etat: (seq, v, origine = null, evenements = [], plus = {}) =>
      envoyer({ type: "etat", seq, siege: 0, regles: REGLES, origine, evenements, vue: v, presents: v.joueurs.map(() => true), echeance: null, relecture: null, ...plus } satisfies MessageEtat),
  };
  await page.addInitScript(([cle, code]) => localStorage.setItem(cle!, code!), [`${SLUG}.salons`, CODE]);
  await page.routeWebSocket(/\/api\//, (ws) => {
    socket = ws;
    ws.onMessage((texte) => {
      const recu = JSON.parse(String(texte)) as { type: string; ref: number; seq: number };
      if (recu.type === "entrer") {
        envoyer({ type: "salon", code: CODE, mode, niveau: mode === "solo" ? "normal" : null, rang: 0, createur: 0, lance: true,
          places: depart.joueurs.map((j, rang) => ({ rang, equipage: j.equipage, present: true })) } satisfies MessageSalon);
        serveur.accueil();
      } else if (recu.type === "apercu") envoyer({ type: "apercu", ref: recu.ref, seq: recu.seq, cout: 0, reste: 3, score: { balises: 0, liaisons: 0, total: 0 }, voisines: [], atteignables: [] });
      else if (recu.type === "coup") serveur.coups.push(recu);
    });
  });
  await page.goto(`${langue === "en" ? "en/" : ""}?salon=${CODE}`);
  await page.locator(".tour, .resultat").first().waitFor();
  return serveur;
}

/** Relève à chaque image ce que dit chaque partie de l'écran, et garde tout ce qui est annoncé au lecteur d'écran. */
export const observer = (page: Page) => page.evaluate(() => {
  const texte = (c: string) => document.querySelector(c)?.textContent?.trim() ?? "";
  const images: object[] = [], annonces: string[] = [];
  Object.assign(window, { images, annonces });
  const relever = () => {
    images.push({
      haut: /À vous de jouer|Your turn/.test(texte(".tour")), panneau: document.querySelector<HTMLElement>(".composeur")?.dataset.actif === "true",
      tableau: [...document.querySelectorAll(".scores tbody td:nth-child(2)")].map((e) => e.textContent).join(),
      fiches: [...document.querySelectorAll(".points b")].map((e) => e.textContent).join(),
      journal: document.querySelectorAll(".journal li").length, lecon: texte(".lecon p"),
      vole: [...document.querySelectorAll(".plateau2d .equipage")].some((e) => e.getAnimations().length > 0 && e.getAnimations().some((a) => a.playState === "running")),
    });
    requestAnimationFrame(relever);
  };
  requestAnimationFrame(relever);
  new MutationObserver((liste) => {
    for (const m of liste) {
      const zone = (m.target instanceof Element ? m.target : m.target.parentElement)?.closest("[role=status], [role=log], [role=alert]");
      const ajout = [...m.addedNodes].map((x) => x.textContent).join("").trim();
      if (zone && ajout) annonces.push(ajout);
    }
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
});
export interface Image { haut: boolean; panneau: boolean; tableau: string; fiches: string; journal: number; lecon: string; vole: boolean }
export const releve = (page: Page): Promise<{ images: Image[]; annonces: string[] }> =>
  page.evaluate(() => { const w = window as unknown as { images: Image[]; annonces: string[] }; return { images: w.images, annonces: w.annonces }; });
