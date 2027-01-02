/** Les seuls mots propres à la vue en relief. */
export const TEXTES_3D = {
  fr: {
    dessus: "Vue de dessus", incline: "Vue inclinée", recentrer: "Recentrer",
    points: (nom: string, n: number) => `${nom} : +${n} pt${n > 1 ? "s" : ""}`,
    elan: (nom: string, n: number) => `${nom} : +${n} élan`,
  },
  en: {
    dessus: "Top view", incline: "Tilted view", recentrer: "Recentre",
    points: (nom: string, n: number) => `${nom}: +${n} pt${n > 1 ? "s" : ""}`,
    elan: (nom: string, n: number) => `${nom}: +${n} momentum`,
  },
};
