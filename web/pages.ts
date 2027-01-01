/** Pages écrites à la construction : le jeu, le guide des règles et la méthode, en français et en anglais. */
import { NOM, SLUG } from "./src/textes.ts";

export type Langue = "fr" | "en";
export const RACINE = `/projects/${SLUG}/`;
const SITE = "https://tferhat.com";

/** Adresse de chaque page dans les deux langues. */
const ADRESSES = {
  jeu: { fr: "", en: "en/" },
  guide: { fr: "guide/", en: "en/guide/" },
  methode: { fr: "methode/", en: "en/method/" },
} as const;
type Nom = keyof typeof ADRESSES;

const MENU: Record<Langue, Record<Nom, string>> = {
  fr: { jeu: "Jouer", guide: "Règles", methode: "Méthode" },
  en: { jeu: "Play", guide: "Rules", methode: "Method" },
};

function page(nom: Nom, langue: Langue, titre: string, resume: string, contenu: string, tete = ""): string {
  const autre: Langue = langue === "fr" ? "en" : "fr";
  const lien = (n: Nom) => `<a href="${ADRESSES[n][langue] || "./"}"${n === nom ? ' aria-current="page"' : ""}>${MENU[langue][n]}</a>`;
  return `<!doctype html>
<html lang="${langue}">
<head>
  <meta charset="utf-8">
  <!-- Les liens et appels relatifs partent d'ici, y compris depuis un lien profond. -->
  <base href="${RACINE}">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${titre}</title>
  <meta name="description" content="${resume}">
  <link rel="canonical" href="${SITE}${RACINE}${ADRESSES[nom][langue]}">
  <link rel="alternate" hreflang="fr" href="${SITE}${RACINE}${ADRESSES[nom].fr}">
  <link rel="alternate" hreflang="en" href="${SITE}${RACINE}${ADRESSES[nom].en}">
  <link rel="icon" href="icone.svg" type="image/svg+xml">
  <link rel="stylesheet" href="style.css">
${tete}</head>
<body>
  <header>
    <nav aria-label="${NOM}">${lien("jeu")} ${lien("guide")} ${lien("methode")}</nav>
    <a href="${ADRESSES[nom][autre] || "./"}" hreflang="${autre}" lang="${autre}">${autre === "fr" ? "Français" : "English"}</a>
  </header>
  <main>
${contenu}
  </main>
</body>
</html>
`;
}

const paragraphes = (lignes: string[]) => lignes.map((l) => (l.startsWith("<") ? l : `<p>${l}</p>`)).map((l) => `    ${l}`).join("\n");

export function jeu(langue: Langue, modules: string[]): string {
  const [resume, attente, sans] = langue === "fr"
    ? ["Posez des vents, reliez les îles. Un jeu de plateau au tour par tour, seul ou de 2 à 4 joueurs, sans compte.", "Chargement…", `${NOM} a besoin de JavaScript.`]
    : ["Place winds, link islands. A turn-based board game, alone or with 2 to 4 players, no account needed.", "Loading…", `${NOM} needs JavaScript.`];
  const tete = modules.map((m) => `  <link rel="modulepreload" href="app/${m}">\n`).join("") + '  <script type="module" src="app/main.js"></script>\n';
  return page("jeu", langue, NOM, resume!, `    <h1>${NOM}</h1>\n    <p>${attente}</p>\n    <noscript><p>${sans}</p></noscript>`, tete);
}

export const guide = (langue: Langue): string => langue === "fr"
  ? page("guide", "fr", `Règles de ${NOM}`, `Les règles de ${NOM} en une page : poser un vent, puis se déplacer ou attendre.`, paragraphes([
    "<h1>Règles</h1>",
    "Les nombres exacts (points, élan, tours) sont ceux affichés pendant la partie.",
    "<h2>But</h2>", "Finir avec le plus de points. On en gagne en laissant des balises sur les îles et en les reliant entre elles.",
    "<h2>Un tour</h2>",
    "<ol><li><strong>Poser</strong> une des tuiles offertes sur une case de ciel, dans la direction de votre choix. Les îles, les cases où se trouve un équipage et la case du tour précédent sont interdites. Une tuile déjà là est remplacée.</li><li><strong>Partir ou rester.</strong> Partir coûte de l'élan ; rester sur place en redonne.</li></ol>",
    "<h2>Vents</h2>",
    "Quitter une case dans le sens de son vent est gratuit. Plus on s'en écarte, plus cela coûte ; contre le vent d'un Courant, c'est interdit. La Fourche souffle dans deux directions voisines, le Tourbillon dans toutes. Un trajet ne repasse jamais par la même case.",
    "<h2>Balises et liaisons</h2>",
    "Atteindre ou traverser une île y laisse votre balise et rapporte des points. Si d'autres l'avaient déjà atteinte, ils en gagnent aussi. Deux îles rencontrées à la suite dans un même trajet sont reliées ; votre plus grand groupe d'îles reliées compte dans le score.",
    "<h2>Absence</h2>", "À plusieurs, le temps de chaque tour est limité. Une personne absente trop longtemps est remplacée par l'automate, et reprend sa place quand elle revient. Seul, il n'y a pas de limite.",
  ]))
  : page("guide", "en", `${NOM} rules`, `${NOM}'s rules on one page: place a wind, then move or wait.`, paragraphes([
    "<h1>Rules</h1>",
    "The exact numbers (points, momentum, turns) are the ones shown during the game.",
    "<h2>Goal</h2>", "Finish with the most points. You earn them by leaving beacons on islands and linking those islands together.",
    "<h2>A turn</h2>",
    "<ol><li><strong>Place</strong> one of the tiles on offer on a sky space, facing the way you choose. Islands, spaces holding a crew and the space used on the previous turn are not allowed. A tile already there is replaced.</li><li><strong>Go or stay.</strong> Going costs momentum; staying gives some back.</li></ol>",
    "<h2>Winds</h2>",
    "Leaving a space along its wind is free. The further you turn from it, the more it costs; going straight against a Current is not allowed. A Fork blows in two neighbouring directions, a Whirlwind in all of them. A route never uses the same space twice.",
    "<h2>Beacons and links</h2>",
    "Reaching or crossing an island leaves your beacon there and earns points. Players who were there before you earn some too. Two islands met one after the other on the same route are linked; your largest group of linked islands counts towards your score.",
    "<h2>Being away</h2>", "With several players, each turn is timed. Someone away for too long is replaced by the computer, and takes the seat back on return. Alone, there is no limit.",
  ]));

export const methode = (langue: Langue): string => langue === "fr"
  ? page("methode", "fr", `Méthode de ${NOM}`, `Comment ${NOM} tire au sort, juge les coups et garde les parties.`, paragraphes([
    "<h1>Méthode</h1>",
    "<h2>Hasard vérifiable</h2>", "Le serveur tire une graine secrète au lancement. La carte, l'ordre de jeu et l'ordre des tuiles en découlent. Elle est révélée à la fin : la relecture rejoue toute la partie à partir d'elle et n'est montrée que si le résultat est identique.",
    "<h2>Un seul arbitre</h2>", "Le serveur juge chaque coup ; la page ne fait qu'afficher ce qu'il envoie. Un coup est enregistré avant d'être montré : une coupure ne fait pas perdre un coup déjà vu.",
    "<h2>Automate</h2>", "Il compare des coups possibles à partir de ce que tout le monde voit. Il ne connaît ni la graine ni la prochaine tuile. Ce n'est pas une intelligence artificielle entraînée.",
    "<h2>Données</h2>", "Aucun compte, aucun nom libre, aucun outil de mesure d'audience. Votre navigateur garde un jeton qui prouve votre place. Votre adresse sert seulement à limiter les abus ; elle n'est jamais enregistrée. Une partie finie est effacée à la date indiquée dans sa relecture.",
    "<h2>Limite</h2>", "Si les règles changent, les parties en cours sont fermées et les anciennes relectures ne s'ouvrent plus.",
  ]))
  : page("methode", "en", `How ${NOM} works`, `How ${NOM} draws at random, judges moves and keeps games.`, paragraphes([
    "<h1>Method</h1>",
    "<h2>Randomness you can check</h2>", "The server draws a secret seed when the game starts. The map, the playing order and the order of the tiles all come from it. It is revealed at the end: the replay plays the whole game again from it, and is only shown if the result is identical.",
    "<h2>One referee</h2>", "The server judges every move; the page only shows what it sends. A move is saved before it is shown: losing the connection never loses a move you have seen.",
    "<h2>Computer player</h2>", "It compares possible moves using only what everyone can see. It knows neither the seed nor the next tile. It is not a trained artificial intelligence.",
    "<h2>Data</h2>", "No account, no free-text name, no audience tracking. Your browser keeps a token that proves your seat. Your address is only used to limit abuse and is never stored. A finished game is deleted on the date shown in its replay.",
    "<h2>Limit</h2>", "If the rules change, games in progress are closed and older replays no longer open.",
  ]));
