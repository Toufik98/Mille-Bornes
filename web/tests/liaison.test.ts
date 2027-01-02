import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import type { Coup, MessageEtat, MessageSalon, Pose } from "../src/contrat.ts";
import { Etat } from "../src/etat.ts";
import { adresseDeLaPartie, type EtatLiaison, Liaison, type ReponseApercu } from "../src/liaison.ts";
import { aUnePlace, type Memoire, monJeton, noterPlace, oublierPlace } from "../src/memoire.ts";

const JETON = "ab".repeat(16);
const pose: Pose = { place: 0, dir: 0, case: [1, 0] };
const coup: Coup = { pose, trajet: [[1, 0]] };

class FausseSocket {
  envoyes: Record<string, unknown>[] = [];
  fermee = false;
  onopen: any = null; onmessage: any = null; onclose: any = null;
  send(texte: string) { this.envoyes.push(JSON.parse(texte)); }
  close() { this.fermee = true; }
  recevoir(message: object) { this.onmessage({ data: JSON.stringify({ v: 1, ...message }) }); }
  couper(code = 1006, reason = "") { this.onclose({ code, reason }); }
  get coups() { return this.envoyes.filter((m) => m.type === "coup"); }
  get apercus() { return this.envoyes.filter((m) => m.type === "apercu"); }
}

function fausseMemoire(): Memoire {
  const m = new Map<string, string>();
  return { lire: (c) => m.get(c) ?? null, ecrire: (c, v) => void m.set(c, v), effacer: (c) => void m.delete(c) };
}

let sockets: FausseSocket[], etats: EtatLiaison[], vus: string[], temps: number, memoire: Memoire;
let minuteries: { a: number; action: () => void }[];
beforeEach(() => { sockets = []; etats = []; vus = []; temps = 0; minuteries = []; memoire = fausseMemoire(); });

function avancer(ms: number) {
  const fin = temps + ms;
  for (;;) {
    const m = minuteries.filter((x) => x.a <= fin).sort((x, y) => x.a - y.a)[0];
    if (!m) break;
    minuteries.splice(minuteries.indexOf(m), 1);
    temps = m.a;
    m.action();
  }
  temps = fin;
}

function lancer() {
  const l = new Liaison("K7M2QX", JETON, {
    salon: () => vus.push("salon"), etat: (m) => vus.push(`etat ${m.seq}`),
    refus: (r) => vus.push(`refus ${r.code}`), liaison: (e) => etats.push(e),
  }, memoire, {
    socket: () => { const s = new FausseSocket(); sockets.push(s); return s; },
    minuterie(ms, action) {
      const m = { a: temps + ms, action };
      minuteries.push(m);
      return () => { const i = minuteries.indexOf(m); if (i >= 0) minuteries.splice(i, 1); };
    },
    hasard: () => 0.5,
  });
  l.ouvrir();
  return l;
}
const salon = (lance = true): MessageSalon =>
  ({ type: "salon", code: "K7M2QX", mode: "solo", niveau: null, rang: 0, createur: 0, lance, places: [] });
const etat = (seq: number, echeance: number | null = null) =>
  ({ type: "etat", seq, siege: 0, origine: null, evenements: [], echeance, vue: { actif: 0, fin: null, joueurs: [] } }) as unknown as MessageEtat;
const derniere = () => sockets.at(-1)!;
function entrer(seq = 0) {
  derniere().onopen();
  derniere().recevoir(salon());
  derniere().recevoir(etat(seq));
}

test("entre avec le jeton dans un message, jamais dans l'adresse", () => {
  lancer();
  entrer();
  assert.deepEqual(sockets[0]!.envoyes, [{ v: 1, type: "entrer", jeton: JETON }]);
  assert.deepEqual(etats.map((e) => e.sorte), ["ouverture", "ouverte"]);
  assert.equal(adresseDeLaPartie("K7M2QX", "https://x.test/projects/jeu/"), "wss://x.test/projects/jeu/api/v1/salons/K7M2QX/ws");
  assert.equal(adresseDeLaPartie("a/b", "http://x.test:81/p/"), "ws://x.test:81/p/api/v1/salons/a%2Fb/ws");
});

test("revient après une coupure, en attendant de plus en plus", () => {
  lancer();
  const attentes = [];
  for (let i = 0; i < 8; i++) {
    derniere().couper();
    const e = etats.at(-1)!;
    assert.equal(e.sorte, "coupee");
    if (e.sorte === "coupee") { attentes.push(e.dans); avancer(e.dans - 1); assert.equal(sockets.length, i + 1); avancer(1); }
    assert.equal(sockets.length, i + 2);
  }
  assert.deepEqual(attentes, [500, 1000, 2000, 4000, 8000, 15000, 15000, 15000]);
  entrer(); // une entrée réussie remet le délai au départ
  derniere().couper(1012);
  assert.deepEqual(etats.at(-1), { sorte: "coupee", dans: 500, raison: null });
});

test("reessayer n'attend pas et n'ouvre pas deux connexions", () => {
  const l = lancer();
  derniere().couper();
  l.reessayer();
  l.reessayer();
  assert.equal(sockets.length, 2);
  avancer(5000);
  assert.equal(sockets.length, 2);
});

for (const [code, raison, refus, attendu] of [
  [4001, "remplacee", null, "remplacee"], [1008, "inconnu", "inconnu", "inconnu"],
  [1008, "partie_illisible", "partie_illisible", "partie_illisible"], [1008, "debit", "debit", "debit"], [1009, "", null, "inconnu"],
] as const) {
  test(`fermeture ${code} ${raison} : n'insiste pas`, () => {
    lancer();
    derniere().onopen();
    if (refus) derniere().recevoir({ type: "refus", code: refus });
    derniere().couper(code, raison);
    assert.deepEqual(etats.at(-1), { sorte: "finie", raison: attendu });
    avancer(60_000);
    assert.equal(sockets.length, 1);
  });
}

test("après un remplacement, la personne peut reprendre ici", () => {
  const l = lancer();
  entrer();
  derniere().couper(4001);
  l.reessayer();
  assert.equal(sockets.length, 2);
});

test("serveur plein : attend plus longtemps ; entrée trop lente : réessaie", () => {
  lancer();
  derniere().recevoir({ type: "refus", code: "sature" });
  derniere().couper(1013, "sature");
  assert.deepEqual(etats.at(-1), { sorte: "coupee", dans: 5000, raison: "sature" });
  avancer(5000);
  derniere().couper(1008, "entree");
  assert.equal(etats.at(-1)!.sorte, "coupee");
});

test("coup coupé : le même message repart, même identifiant", () => {
  const l = lancer();
  entrer(4);
  l.jouer(coup, 4);
  l.jouer(coup, 4); // deuxième clic : sans effet
  const [envoye] = derniere().coups;
  assert.equal(derniere().coups.length, 1);
  derniere().couper();
  avancer(500);
  entrer(4);
  assert.deepEqual(derniere().coups, [envoye]);
  assert.ok(l.coupEnAttente);
  derniere().recevoir(etat(5));
  assert.ok(!l.coupEnAttente);
  derniere().couper();
  avancer(500);
  entrer(5);
  assert.equal(derniere().coups.length, 0);
});

test("coup gardé quand la page est rechargée", () => {
  const l = lancer();
  entrer(4);
  l.jouer(coup, 4);
  const [envoye] = derniere().coups;
  l.fermer();
  const autre = lancer();
  assert.ok(autre.coupEnAttente);
  entrer(6); // la partie a avancé : renvoyer pour savoir si ce coup a compté
  assert.deepEqual(derniere().coups, [envoye]);
  derniere().recevoir({ type: "refus", code: "perime", coup_id: envoye!.coup_id });
  assert.ok(!autre.coupEnAttente);
  assert.ok(vus.includes("refus perime"));
  assert.equal(memoire.lire("coup.K7M2QX"), null);
});

test("coup joué pendant la coupure : part à l'entrée", () => {
  const l = lancer();
  entrer(2);
  derniere().couper();
  l.jouer(coup, 2);
  avancer(500);
  derniere().onopen();
  assert.equal(derniere().coups.length, 0);
  derniere().recevoir(salon());
  derniere().recevoir(etat(2));
  assert.equal(derniere().coups.length, 1);
});

test("panne et débit : renvoie le même coup ; coup illégal : l'abandonne", () => {
  const l = lancer();
  entrer(0);
  l.jouer(coup, 0);
  const id = derniere().coups[0]!.coup_id;
  derniere().recevoir({ type: "refus", code: "panne", coup_id: id });
  assert.ok(l.coupEnAttente);
  avancer(3000);
  derniere().recevoir({ type: "refus", code: "debit", coup_id: id });
  avancer(1000);
  assert.deepEqual(derniere().coups.map((c) => c.coup_id), [id, id, id]);
  derniere().recevoir({ type: "refus", code: "illegal", motif: "energie", coup_id: id });
  assert.ok(!l.coupEnAttente);
  avancer(9000);
  assert.equal(derniere().coups.length, 3);
});

test("une présence qui change ne confirme pas le coup", () => {
  const l = lancer();
  entrer(3);
  l.jouer(coup, 3);
  derniere().recevoir(etat(3));
  assert.ok(l.coupEnAttente);
});

test("connexion morte sans le dire : rouverte après l'attente", () => {
  const l = lancer();
  entrer(0);
  avancer(3_600_000); // rien n'est dû : en solo on peut réfléchir une heure
  assert.equal(sockets.length, 1);
  l.jouer(coup, 0);
  avancer(10_000);
  assert.ok(sockets[0]!.fermee);
  avancer(500);
  assert.equal(sockets.length, 2);
  entrer(0);
  assert.equal(derniere().coups.length, 1);
  derniere().recevoir(etat(1, 60_000)); // tour limité : une nouvelle est due après l'échéance
  avancer(69_999);
  assert.equal(sockets.length, 2);
  avancer(1000);
  assert.equal(sockets.length, 3);
});

test("échéance démesurée : l'attente reste bornée", () => {
  lancer();
  const s = sockets[0]!;
  s.onopen();
  s.recevoir(salon());
  s.recevoir(etat(1, 1e12));
  avancer(609_000);
  assert.equal(s.fermee, false);
  avancer(2000);
  assert.equal(s.fermee, true);
});

test("messages d'une ancienne connexion ignorés, et plus rien après fermer", () => {
  const l = lancer();
  entrer(0);
  const ancienne = derniere();
  ancienne.couper();
  avancer(500);
  entrer(1);
  const avant = vus.length;
  ancienne.recevoir(etat(0));
  ancienne.couper();
  assert.equal(vus.length, avant);
  l.fermer();
  derniere().recevoir(etat(2));
  derniere().couper();
  avancer(60_000);
  assert.equal(vus.length, avant);
  assert.equal(sockets.length, 2);
});

test("aperçu : une demande en vol, la dernière gagne", async () => {
  const l = lancer();
  entrer(0);
  const demandes = [1, 2, 3].map((q) => l.apercu(pose, [[q, 0]], 0));
  assert.equal(derniere().apercus.length, 1);
  derniere().recevoir({ type: "apercu", ref: 1, seq: 0 });
  assert.deepEqual(derniere().apercus.map((a) => [a.ref, a.trajet]), [[1, [[1, 0]]], [2, [[3, 0]]]]);
  derniere().recevoir({ type: "refus", ref: 2, code: "illegal", motif: "energie" });
  const [un, deux, trois] = (await Promise.all(demandes)) as (ReponseApercu | null)[];
  assert.deepEqual([un, deux, (trois as { motif?: string }).motif], [null, null, "energie"]);
  assert.ok(!vus.includes("refus illegal"));
});

test("aperçu refusé pour débit : repart seul, ou laisse la place au suivant", async () => {
  const l = lancer();
  entrer(0);
  const un = l.apercu(pose, [], 0);
  derniere().recevoir({ type: "refus", ref: 1, code: "debit" });
  avancer(500);
  assert.deepEqual(derniere().apercus.map((a) => a.ref), [1, 2]);
  const deux = l.apercu(pose, [[1, 0]], 0);
  derniere().recevoir({ type: "refus", ref: 2, code: "debit" });
  avancer(500);
  derniere().recevoir({ type: "apercu", ref: 3, seq: 0 });
  assert.equal(await un, null);
  assert.equal((await deux)!.type, "apercu");
});

test("aperçu abandonné par un coup joué ou une coupure", async () => {
  const l = lancer();
  entrer(0);
  const un = l.apercu(pose, [], 0);
  derniere().recevoir(etat(1));
  assert.equal(await un, null);
  const deux = l.apercu(pose, [], 1);
  derniere().couper();
  assert.equal(await deux, null);
  assert.equal(await l.apercu(pose, [], 1), null);
});

test("l'échéance vient de la durée reçue et de l'horloge de la page", () => {
  let t = 1000;
  const e = new Etat(() => t);
  assert.equal(e.reste, null);
  assert.equal(e.recevoir(etat(0, 60_000)), false);
  t += 45_000;
  assert.equal(e.reste, 15_000);
  t += 45_000;
  assert.equal(e.reste, 0);
  e.recevoir(etat(1, null));
  assert.equal(e.reste, null);
});

test("jeton et places gardés", () => {
  const jeton = monJeton(memoire);
  assert.match(jeton, /^[0-9a-f]{32}$/);
  assert.equal(monJeton(memoire), jeton);
  memoire.ecrire("jeton", "abîmé");
  assert.match(monJeton(memoire), /^[0-9a-f]{32}$/);
  for (let i = 0; i < 25; i++) noterPlace(memoire, `C${i}`);
  noterPlace(memoire, "C24");
  assert.ok(aUnePlace(memoire, "C24") && aUnePlace(memoire, "C5") && !aUnePlace(memoire, "C4"));
  oublierPlace(memoire, "C24");
  assert.ok(!aUnePlace(memoire, "C24"));
});
