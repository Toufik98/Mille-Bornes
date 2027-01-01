import assert from "node:assert/strict";
import test from "node:test";
import type { Case } from "../src/contrat.ts";
import { direCiel, TEXTES } from "../src/textes.ts";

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
