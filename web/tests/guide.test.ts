import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import type { Evenement, MessageEtat } from "../src/contrat.ts";
import { conseiller } from "../src/guide.ts";
import { direCoup, TEXTES } from "../src/textes.ts";

/** Parties guidées jouées par le moteur. `possibles` : pour chaque leçon, ce coup mène-t-il vraiment à l'île ? */
type Tour = MessageEtat & { possibles: boolean[] };
const parties = JSON.parse(readFileSync(new URL("guide.json", import.meta.url), "utf8")) as { suivre: Tour[]; rester: Tour[]; ecarts: Tour[][] };
const t = TEXTES.fr;
const textes = (tours: Tour[]) => tours.map((m) => conseiller(m, t)?.texte ?? null);

test("guide : la leçon suivie pas à pas", () => {
  assert.deepEqual(textes(parties.suivre), [
    t.guide.versLePort("E"), t.guide.plusLoin("G", "E"), `${t.guide.partage("E", 1)} ${t.guide.sansElan}`, t.guide.autresVents, null,
  ]);
});

test("guide : rester trois fois ne fait parler ni d'élan épuisé, ni de gain, ni d'îles reliées", () => {
  assert.deepEqual(textes(parties.rester).slice(0, 3), Array(3).fill(t.guide.versLePort("E")));
});

test("guide : sur des parties qui s'écartent de la leçon, chaque phrase est vraie", () => {
  const vus = new Set<string>();
  for (const m of [...parties.ecarts.flat(), ...parties.rester]) {
    const conseil = conseiller(m, t), moi = m.vue.joueurs[m.siege]!;
    if (!conseil) continue;
    if (conseil.visee) assert.ok(m.possibles[conseil.visee.ile[0] === 3 ? 0 : 1], "visée impossible");
    if (conseil.texte.includes(t.guide.sansElan)) assert.equal(moi.energie, 0);
    if (conseil.texte.includes("vous gagnez")) assert.ok(m.evenements.some((e) => e.type === "balise" && e.siege === m.siege));
    vus.add(conseil.visee ? "visee" : conseil.texte.includes(t.guide.sansElan) ? "sansElan" : conseil.texte);
  }
  assert.ok(vus.size >= 4, [...vus].join(" | "));
});

test("dernier coup : les îles et les gains d'abord, le vent et sa place ensuite", () => {
  const iles = parties.suivre[0]!.vue.iles;
  const coup: Evenement[] = [
    { type: "tuile_posee", case: [1, 0], tuile: "brise", dir: 0, remplacee: null },
    { type: "pas", siege: 0, de: [0, 0], vers: [3, 0], cout: 2, energie: 1 },
    { type: "balise", siege: 0, case: [3, 0], points: 3 }, { type: "balise", siege: 1, case: [3, 0], points: 1 },
    { type: "liaison", siege: 0, a: [0, 0], b: [3, 0] },
  ];
  assert.equal(direCoup(t, coup, ["Héron", "Sterne"], 0, "automate", iles), "Héron (automate)\u00a0: +3 sur l'île E, relie le Port et l'île E, Sterne +1. Vent posé\u00a0: Courant vers l'est, à l'est du Port.");
  assert.equal(direCoup(TEXTES.en, coup.slice(0, 2), ["Heron", "Tern"], 0, "joueur", iles), "Heron: goes to island E. Wind placed: Current towards east, east of the Harbour.");
});
