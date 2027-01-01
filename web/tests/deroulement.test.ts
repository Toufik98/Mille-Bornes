import assert from "node:assert/strict";
import test from "node:test";
import type { Evenement, MessageEtat, Origine } from "../src/contrat.ts";
import { Deroulement, dureeDuCoup } from "../src/deroulement.ts";

const pas: Evenement = { type: "pas", siege: 0, de: [0, 0], vers: [1, 0], cout: 0, energie: 0 };
const etat = (seq: number, origine: Origine | null = "joueur", plus = {}) =>
  ({ type: "etat", seq, siege: 0, origine, evenements: origine ? [pas] : [], ...plus }) as unknown as MessageEtat;
function suivre(sansAttendre = () => false) {
  const faits: string[] = [];
  const d: Deroulement = new Deroulement({ jouer: (c) => faits.push(`joue ${c.seq}`), raconter: (c) => faits.push(`${c ? "fini" : "montre"} ${d.montre!.seq}`) }, sansAttendre);
  return { d, faits };
}

test("déroulement : chaque coup se joue avant d'être raconté, l'un après l'autre", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { d, faits } = suivre(), duree = dureeDuCoup([pas]);
  d.recevoir(etat(0, null));
  d.recevoir(etat(1));
  d.recevoir(etat(2));
  assert.deepEqual(faits, ["montre 0", "joue 1"]);
  t.mock.timers.tick(duree - 1);
  assert.equal(d.montre!.seq, 0);
  t.mock.timers.tick(1);
  assert.deepEqual(faits.slice(2), ["fini 1", "joue 2"]);
  t.mock.timers.tick(duree);
  assert.deepEqual(faits.slice(4), ["fini 2"]);
  assert.equal(d.enCours, null);
});

test("déroulement : sans attendre, ou pressé, tout est raconté dans l'ordre et tout de suite", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const calme = suivre(() => true);
  for (const m of [etat(0, null), etat(1), etat(2)]) calme.d.recevoir(m);
  assert.deepEqual(calme.faits, ["montre 0", "joue 1", "fini 1", "joue 2", "fini 2"]);
  const { d, faits } = suivre();
  for (const m of [etat(0, null), etat(1), etat(2), etat(3)]) d.recevoir(m);
  d.presser();
  assert.deepEqual(faits.filter((x) => x.startsWith("fini")), ["fini 1", "fini 2", "fini 3"]);
  t.mock.timers.tick(60_000);
  assert.equal(faits.length, 7);
});

test("déroulement : un saut remet l'écran à jour et oublie ce qui restait à jouer", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { d, faits } = suivre();
  for (const m of [etat(0, null), etat(1), etat(2), etat(7, null)]) d.recevoir(m);
  t.mock.timers.tick(60_000);
  assert.deepEqual(faits, ["montre 0", "joue 1", "montre 7"]);
});

test("déroulement : une présence ne change ni l'instant, ni le coup raconté", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { d, faits } = suivre();
  for (const m of [etat(0, null), etat(1), etat(1, null, { presents: [true, false] })]) d.recevoir(m);
  assert.deepEqual(faits, ["montre 0", "joue 1"]);
  t.mock.timers.tick(5000);
  assert.deepEqual(faits.slice(2), ["fini 1"]);
  assert.deepEqual(d.montre!.presents, [true, false]);
  assert.deepEqual(d.montre!.evenements, [pas]);
});
