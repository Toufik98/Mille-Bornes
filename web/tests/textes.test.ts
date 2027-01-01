import assert from "node:assert/strict";
import test from "node:test";
import type { Case, Vue } from "../src/contrat.ts";
import { direCiel, direDepartage, TEXTES } from "../src/textes.ts";

test("départage : même ordre que le serveur, points, balises, élan", () => {
  const fin = (gagnants: number[], ...j: [points: number, balises: number, elan: number][]) => ({ fin: { gagnants, graine: "" },
    joueurs: j.map(([total, b, energie]) => ({ score: { total }, energie, balises: [[0, 0], ...Array.from({ length: b }, (_, i): Case => [1, i])] })) }) as unknown as Vue;
  const { fr } = TEXTES, d = fr.departage;
  assert.equal(direDepartage(fr, fin([1], [30, 9, 6], [40, 5, 0])), "");
  assert.equal(direDepartage(fr, fin([1], [40, 5, 6], [40, 6, 0])), d.balises(40, 6, 5));
  assert.equal(direDepartage(fr, fin([0], [40, 5, 2], [40, 5, 1], [40, 4, 6])), d.elan(40, 2, 1));
  assert.equal(direDepartage(fr, fin([0, 1], [40, 5, 2], [40, 5, 2], [39, 9, 6])), d.parfaite);
});

test("case de ciel : toujours dite par le Port ou une île voisine, sur les trois cartes", () => {
  const demis: Case[][] = [[[3, 0], [1, 2], [-1, 3], [-2, 2]], [[2, -1], [0, 2], [3, -3], [2, 1]], [[1, 1], [3, -1], [0, 3], [-2, 3]]];
  for (const demi of demis) {
    const iles = demi.flatMap(([q, r]): Case[] => [[q, r], [-q, -r]]);
    for (let q = -3; q <= 3; q++) for (let r = -3; r <= 3; r++) {
      if (Math.abs(q + r) > 3 || (!q && !r) || iles.some(([a, b]) => a === q && b === r)) continue;
      for (const langue of ["fr", "en"] as const) assert.match(direCiel(TEXTES[langue], [q, r], iles), /^(à l'|au )[a-z-]+ (du Port|de l'île [A-H])$|^[a-z-]+ of (the Harbour|island [A-H])$/);
    }
  }
  assert.equal(direCiel(TEXTES.fr, [1, 0], [[3, 0], [-3, 0]]), "à l'est du Port");
});
