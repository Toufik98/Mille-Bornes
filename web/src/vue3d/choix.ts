/** Case désignée par un rayon : première colonne hexagonale touchée. Calcul exact, sans passer par les triangles. */
import type { Case } from "../contrat.ts";
import { angle, CASES, centre, dessusDe, type Point } from "./geometrie.ts";

export function designe(origine: Point, sens: Point, iles: Case[]): Case | null {
  let trouvee: Case | null = null, pres = Infinity;
  for (const c of CASES) {
    const [x, z] = centre(c);
    let entre = 0, sort = Infinity;
    const couper = (nx: number, ny: number, nz: number, d: number) => {
      const vers = nx * sens[0] + ny * sens[1] + nz * sens[2];
      const ecart = d - (nx * (origine[0] - x) + ny * origine[1] + nz * (origine[2] - z));
      if (vers === 0) { if (ecart < 0) sort = -1; } else if (vers < 0) entre = Math.max(entre, ecart / vers);
      else sort = Math.min(sort, ecart / vers);
    };
    couper(0, 1, 0, dessusDe(c, iles));
    couper(0, -1, 0, 0.1);
    for (let d = 0; d < 6; d++) couper(Math.cos(angle(d)), 0, Math.sin(angle(d)), Math.sqrt(3) / 2);
    if (entre <= sort && entre < pres) { pres = entre; trouvee = c; }
  }
  return trouvee;
}
