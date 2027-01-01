import assert from "node:assert/strict";
import test from "node:test";
import type { Case } from "../src/contrat.ts";
import { lettreDe, lettresDesIles } from "../src/vue.ts";

test("lettres des îles : de haut en bas puis de gauche à droite, quel que soit l'ordre reçu", () => {
  const iles: Case[] = [[3, 0], [1, 2], [-1, 3], [-2, 2], [-3, 0], [-1, -2], [1, -3], [2, -2]];
  assert.deepEqual(lettresDesIles(iles), ["E", "G", "H", "F", "D", "B", "A", "C"]);
  assert.equal(lettreDe([...iles].reverse(), [3, 0]), "E");
  assert.equal(lettreDe(iles, [0, 0]), null);
});
