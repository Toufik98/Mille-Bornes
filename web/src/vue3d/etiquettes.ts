/** Étiquettes posées sur le plateau : ni moteur 3D, ni page. */
/** Centre et demi-largeur d'une étiquette, en pixels. */
export interface Boite { x: number; y: number; demi: number }

/** Garde chaque gain, haut de `h`, entier dans le cadre et au-dessus ou au-dessous de ceux déjà placés, jamais dessus. */
export function rangerGains(voulues: Boite[], largeur: number, hauteur: number, h: number): Boite[] {
  const placees: Boite[] = [];
  for (const { x: vx, y: vy, demi } of voulues) {
    const x = Math.max(demi, Math.min(largeur - demi, vx)), y0 = Math.max(h / 2, Math.min(hauteur - h / 2, vy));
    const libre = (y: number) => placees.every((p) => Math.abs(p.x - x) >= p.demi + demi || Math.abs(p.y - y) >= h);
    // Les seules hauteurs utiles : celle voulue, ou juste contre une étiquette déjà placée.
    const y = [y0, ...placees.flatMap((p) => [p.y - h, p.y + h])]
      .filter((v) => v >= h / 2 && v <= hauteur - h / 2 && libre(v)).sort((a, b) => Math.abs(a - y0) - Math.abs(b - y0))[0] ?? y0;
    placees.push({ x, y, demi });
  }
  return placees;
}
