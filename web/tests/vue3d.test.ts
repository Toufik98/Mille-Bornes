import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Evenement, Vue } from "../src/contrat.ts";
import { designe } from "../src/vue3d/choix.ts";
import { rangerGains } from "../src/vue3d/etiquettes.ts";
import { CASES, centre, type Point } from "../src/vue3d/geometrie.ts";
import { type Instant, raconter, repos } from "../src/vue3d/recit.ts";

/** Coups d'une partie à quatre automates, sortis du moteur du jeu. VUES : d'autres coups, au même format. */
const coups: { avant: Vue; evenements: Evenement[]; apres: Vue }[] =
  JSON.parse(readFileSync(process.env.VUES ?? new URL("vue3d.json", import.meta.url), "utf8"));

/** Ce que l'œil voit : sans ordre, et sans ce qui a une taille nulle. */
const visible = (i: Instant) => ({
  tuiles: i.tuiles.filter((t) => t.taille > 0).map((t) => JSON.stringify([t.case, t.tuile, t.dir, t.taille])).sort(),
  pions: i.pions.map((p) => (p.vers && p.k === 1 ? p.vers : p.case)),
  balises: i.balises.filter((b) => b.taille > 0).map((b) => JSON.stringify([b.siege, b.case, b.taille])).sort(),
  liaisons: i.liaisons.filter((l) => l.longueur > 0).map((l) => JSON.stringify([l.siege, [l.a, l.b].sort(), l.longueur])).sort(),
});

test("une animation part de l'état d'avant et finit sur l'état reçu", () => {
  for (const { avant, evenements, apres } of coups) {
    const recit = raconter(apres, evenements);
    assert.deepEqual(visible(recit.a(0)), visible(repos(avant)));
    assert.equal(recit.a(0).actif, avant.actif);
    assert.deepEqual(visible(recit.a(recit.total)), visible(repos(apres)));
    assert.deepEqual(recit.a(recit.total).annonces, []);
    assert.equal(recit.a(recit.total).actif, apres.actif);
  }
});

test("les points de chacun sont annoncés avec ceux de l'arrivant", () => {
  const coup = coups.find((c) => c.evenements.filter((e) => e.type === "balise").length > 1)!;
  const recit = raconter(coup.apres, coup.evenements);
  const sieges = new Set<number>();
  for (let t = 0; t < recit.total; t += 20) for (const a of recit.a(t).annonces) sieges.add(a.siege);
  assert.deepEqual(sieges, new Set(coup.evenements.flatMap((e) => (e.type === "balise" ? [e.siege] : []))));
});

test("un rayon vertical désigne la case qu'il touche, et rien hors du plateau", () => {
  const iles = coups[0]!.apres.iles, bas: Point = [0, -1, 0];
  for (const c of CASES) {
    const [x, z] = centre(c);
    for (const [dx, dz] of [[0, 0], [0.8, 0], [-0.8, 0], [0, 0.9], [0, -0.9]]) assert.deepEqual(designe([x + dx!, 20, z + dz!], bas, iles), c);
  }
  assert.equal(designe([8, 20, 0], bas, iles), null);
});

test("gains : jamais l'un sur l'autre, jamais coupés au bord", () => {
  const demi = 90;
  // Quatre gains sur la même île, à chaque coin et au bord d'un plateau de 360 × 340, avec un texte normal puis deux fois plus grand.
  for (const h of [21, 42]) for (const [x, y] of [[0, 0], [360, 0], [180, 5], [350, 170], [0, 340], [360, 340]] as const) {
    const places = rangerGains(Array.from({ length: 4 }, () => ({ x, y, demi })), 360, 340, h);
    places.forEach((a, i) => {
      assert.ok(a.x - demi >= 0 && a.x + demi <= 360 && a.y - h / 2 >= 0 && a.y + h / 2 <= 340);
      for (const b of places.slice(i + 1)) assert.ok(Math.abs(a.y - b.y) >= h || Math.abs(a.x - b.x) >= 2 * demi);
    });
  }
  assert.deepEqual(rangerGains([{ x: 180, y: 100, demi }], 360, 340, 21), [{ x: 180, y: 100, demi }]);
});
