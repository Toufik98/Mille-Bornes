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
/** Page servie avec le statut 404 : elle n'a pas d'adresse à elle. */
type NomOuAbsente = Nom | "absente";

const MENU: Record<Langue, Record<Nom, string>> = {
  fr: { jeu: "Jouer", guide: "Règles", methode: "Méthode" },
  en: { jeu: "Play", guide: "Rules", methode: "Method" },
};

function page(nom: NomOuAbsente, langue: Langue, titre: string, resume: string, contenu: string, tete = ""): string {
  const autre: Langue = langue === "fr" ? "en" : "fr";
  const adresses = ADRESSES[nom === "absente" ? "jeu" : nom];
  const lien = (n: Nom) => `<a href="${ADRESSES[n][langue] || "./"}"${n === nom ? ' aria-current="page"' : ""}>${MENU[langue][n]}</a>`;
  return `<!doctype html>
<html lang="${langue}">
<head>
  <meta charset="utf-8">
  <!-- Les liens et appels relatifs partent d'ici, y compris depuis la page 404. -->
  <base href="${RACINE}">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${titre}</title>
  <meta name="description" content="${resume}">
${nom === "absente" ? "" : `  <link rel="canonical" href="${SITE}${RACINE}${adresses[langue]}">
  <link rel="alternate" hreflang="fr" href="${SITE}${RACINE}${adresses.fr}">
  <link rel="alternate" hreflang="en" href="${SITE}${RACINE}${adresses.en}">
`}  <link rel="icon" href="icone.svg" type="image/svg+xml">
  <link rel="stylesheet" href="style.css">
${tete}</head>
<body>
  <header>
    <nav aria-label="${NOM}">${lien("jeu")} ${lien("guide")} ${lien("methode")}</nav>
    <a href="${adresses[autre] || "./"}" hreflang="${autre}" lang="${autre}">${autre === "fr" ? "Français" : "English"}</a>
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
  const [resume, attente, sans, echec, recharger] = langue === "fr"
    ? ["Posez des vents, reliez les îles. Un jeu de plateau au tour par tour, seul ou de 2 à 4 joueurs, sans compte.", "Chargement…", `${NOM} a besoin de JavaScript.`,
      "Le jeu n'a pas fini de se charger. Vérifiez votre connexion, puis rechargez la page.", "Recharger"]
    : ["Place winds, link islands. A turn-based board game, alone or with 2 to 4 players, no account needed.", "Loading…", `${NOM} needs JavaScript.`,
      "The game has not finished loading. Check your connection, then reload the page.", "Reload"];
  // secours.js d'abord : il doit être prêt avant qu'un module puisse échouer.
  const tete = '  <script src="secours.js"></script>\n' + modules.map((m) => `  <link rel="modulepreload" href="app/${m}">\n`).join("") + '  <script type="module" src="app/main.js"></script>\n';
  return page("jeu", langue, NOM, resume!, `    <h1>${NOM}</h1>
    <p id="attente">${attente}</p>
    <div id="secours" hidden><p class="alerte" role="alert">${echec}</p><button type="button" class="principal">${recharger}</button></div>
    <noscript><p>${sans}</p></noscript>`, tete);
}

export const absente = (langue: Langue): string => langue === "fr"
  ? page("absente", "fr", `Page introuvable · ${NOM}`, "Cette adresse n'existe pas.", paragraphes([
    "<h1>Page introuvable</h1>", "Cette adresse n'existe pas.", `<p><a class="bouton" href="./">Aller à l'accueil</a></p>`,
  ]))
  : page("absente", "en", `Page not found · ${NOM}`, "This address does not exist.", paragraphes([
    "<h1>Page not found</h1>", "This address does not exist.", `<p><a class="bouton" href="en/">Go to the home page</a></p>`,
  ]));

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
    "<h2>Équilibre</h2>", "Le nombre de tours a été choisi d'après des simulations : des programmes jouent entre eux, et l'on compte les victoires selon la place dans l'ordre de jeu. À deux, un programme opposé à lui-même gagne 47 % des parties en jouant le premier, mais de 38 à 60 % selon la carte ; à trois, la deuxième place reste avantagée, avec 43 % des victoires au lieu d'un tiers. Aucune mesure n'a été faite avec de vraies personnes.",
    "<h2>Données</h2>", "Aucun compte, aucun nom libre, aucun outil de mesure d'audience. Votre navigateur garde un jeton, qui prouve votre place, et les codes de vos derniers salons. Si vous utilisez le bouton qui change de plateau, il retient aussi votre choix, à plat ou en relief. Le jeu lit votre adresse seulement pour limiter les abus. Il ne l'enregistre pas ; le serveur web peut la noter dans son journal en cas de panne ou de connexion coupée.",
    // Durées comparées à celles du serveur par test.sh.
    "Un salon qui n'est pas lancé est effacé après 30 minutes sans personne, une partie commencée après 24 heures sans personne. Une partie finie est gardée 30 jours ; pendant ce temps, toute personne qui a le lien de sa relecture peut la voir. Ce qui est effacé du jeu peut rester encore environ deux semaines dans les sauvegardes.",
    "<h2>Limite</h2>", "Si la version des règles change, les parties en cours sont fermées et les anciennes relectures ne s'ouvrent plus. Si seul un nombre change (tours, élan, points), les parties déjà lancées gardent les leurs : elles se finissent et se revoient comme avant.",
  ]))
  : page("methode", "en", `How ${NOM} works`, `How ${NOM} draws at random, judges moves and keeps games.`, paragraphes([
    "<h1>Method</h1>",
    "<h2>Randomness you can check</h2>", "The server draws a secret seed when the game starts. The map, the playing order and the order of the tiles all come from it. It is revealed at the end: the replay plays the whole game again from it, and is only shown if the result is identical.",
    "<h2>One referee</h2>", "The server judges every move; the page only shows what it sends. A move is saved before it is shown: losing the connection never loses a move you have seen.",
    "<h2>Computer player</h2>", "It compares possible moves using only what everyone can see. It knows neither the seed nor the next tile. It is not a trained artificial intelligence.",
    "<h2>Balance</h2>", "The number of turns was chosen from simulations: programs play against each other, and we count the wins for each place in the playing order. With two players, a program facing itself wins 47% of games when it goes first, but between 38% and 60% depending on the map; with three, second place still has an edge, with 43% of wins instead of a third. Nothing has been measured with real people.",
    "<h2>Data</h2>", "No account, no free-text name, no audience tracking. Your browser keeps a token, which proves your seat, and the codes of your latest rooms. If you use the button that switches boards, it also remembers your choice, flat or 3D. The game reads your address only to limit abuse. It does not store it; the web server may write it to its log when something fails or a connection is cut.",
    "A room that has not started is deleted after 30 minutes with nobody in it, a game in progress after 24 hours with nobody in it. A finished game is kept for 30 days; during that time, anyone who has the link to its replay can watch it. What is deleted from the game can stay in the backups for about two more weeks.",
    "<h2>Limit</h2>", "If the version of the rules changes, games in progress are closed and older replays no longer open. If only a number changes (turns, momentum, points), games already started keep their own: they can be finished and replayed as before.",
  ]));
