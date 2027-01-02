/** Pages écrites à la construction : le jeu, le guide des règles et la méthode, en français et en anglais. */
import { exemple, vent } from "./dessin.ts";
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

const paragraphes = (lignes: string[]) => lignes.map((l) => (/^<(?!strong)/.test(l) ? l : `<p>${l}</p>`)).map((l) => `    ${l}`).join("\n")
  .replace(/ (?=[:;!?%»])/g, "\u00a0"); // un signe double ne passe pas seul à la ligne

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

/** Nombres de la page Règles. test.sh les lit dans la page (data-regle) et les compare à ceux du moteur. */
const REGLES = {
  "tours-2": 8, "tours-3": 8, "tours-4": 6, energies: 3, energie_max: 6, gain_conserver: 2, points_balise: 3, points_presence: 1, points_ile: 2,
  tuiles: 26, "tuiles-brise": 14, "tuiles-fourche": 8, "tuiles-tourbillon": 4,
  "cout-sans": 1, "cout-brise-0": 0, "cout-brise-1": 1, "cout-brise-2": 2, "cout-fourche-0": 0, "cout-fourche-1": 1, "cout-fourche-2": 2, "cout-tourbillon-0": 0,
  "exemple-1": 7, "elan-1": 1, "exemple-2": 12, "elan-2": 0, "exemple-3": 13, "exemple-arret": 3,
};
const r = (cle: keyof typeof REGLES): string => `<b data-regle="${cle}">${REGLES[cle]}</b>`;
/** Coût d'une sortie selon l'écart entre le trajet et le vent. */
function couts(titre: string, colonnes: string[], noms: [brise: string, fourche: string, tourbillon: string, sans: string], interdit: string, partout: string, jamais: string): string {
  const ligne = (image: string, nom: string, cases: string) => `<tr><th scope="row">${image}${nom}</th>${cases}</tr>`;
  const td = (...x: string[]) => x.map((v) => `<td>${v}</td>`).join("");
  // Avec un texte très agrandi, le tableau défile dans son cadre, aussi au clavier.
  return `<div class="couts" role="region" aria-label="${titre}" tabindex="0"><table><caption>${titre}</caption><thead><tr>${colonnes.map((c) => `<th scope="col">${c}</th>`).join("")}</tr></thead><tbody>${[
    ligne(vent("brise"), noms[0], td(r("cout-brise-0"), r("cout-brise-1"), r("cout-brise-2"), `<b data-regle="cout-brise-3">${interdit}</b>`)),
    ligne(vent("fourche"), noms[1], td(r("cout-fourche-0"), r("cout-fourche-1"), r("cout-fourche-2"), jamais)),
    ligne(vent("tourbillon"), noms[2], `<td colspan="4">${r("cout-tourbillon-0")} ${partout}</td>`),
    ligne("", noms[3], `<td colspan="4">${r("cout-sans")} ${partout}</td>`),
  ].join("")}</tbody></table></div>`;
}

export const guide = (langue: Langue): string => langue === "fr"
  ? page("guide", "fr", `Règles de ${NOM}`, `Les règles de ${NOM} en une page : poser un vent, puis se déplacer ou attendre.`, paragraphes([
    "<h1>Règles</h1>",
    "<h2>But</h2>", "Finir avec le plus de points. On en gagne en laissant des balises sur les îles, et en reliant ces îles entre elles.",
    "<h2>Au départ</h2>",
    `Tous les équipages sont au Port, au centre du plateau, avec ${r("energies")} élans. On ne peut jamais en avoir plus de ${r("energie_max")}.`,
    `Chacun joue ${r("tours-2")} tours à deux, ${r("tours-3")} à trois et ${r("tours-4")} à quatre. Seul, on joue comme à deux, contre l'automate.`,
    `Le sac contient ${r("tuiles")} vents : ${r("tuiles-brise")} Courants, ${r("tuiles-fourche")} Fourches et ${r("tuiles-tourbillon")} Tourbillons. Trois sont visibles, les mêmes pour tout le monde. Le vent choisi est remplacé à la fin du tour.`,
    "<h2>Un tour</h2>",
    `<ol><li><strong>Poser un vent</strong> sur une case de ciel, dans la direction de votre choix. Sont interdits : le Port, les îles, les cases où se trouve un équipage et la case du vent posé juste avant. Un vent déjà là est remplacé.</li><li><strong>Partir ou rester.</strong> Partir coûte de l'élan. Rester en redonne ${r("gain_conserver")}.</li></ol>`,
    "<h2>Ce que coûte un trajet</h2>",
    "On avance de case en case. Le coût de chaque pas dépend de la case que l'on quitte. Un cran est un sixième de tour, comme avec les boutons qui tournent le vent.",
    couts("Élan dépensé pour quitter une case", ["Case quittée", "Avec le vent", "À un cran", "À deux crans", "Face au vent"], ["Courant", "Fourche", "Tourbillon", "Port, île ou ciel sans vent"], "interdit", "dans tous les sens", "–"),
    "La Fourche souffle dans deux directions voisines : on n'est jamais face à elle. Un trajet ne passe pas deux fois par la même case. Il peut finir dans le ciel, ou sur une case déjà occupée.",
    "<h2>Balises</h2>",
    `Atteindre ou traverser une île y laisse votre balise, une seule fois : ${r("points_balise")} points. Chaque autre équipage qui avait déjà une balise sur cette île gagne alors ${r("points_presence")} point. Une balise ne s'enlève pas.`,
    "<h2>Liaisons</h2>",
    `Deux îles rencontrées à la suite dans un même trajet sont reliées pour vous, jusqu'à la fin. L'île de départ compte. Votre plus grand groupe relié rapporte ${r("points_ile")} points par île. Sans liaison, il ne rapporte rien.`,
    "<strong>Le Port</strong> compte comme une île dans les liaisons, mais ne reçoit pas de balise.",
    "<strong>S'arrêter dans le ciel coupe la liaison.</strong> Il faut aller d'une île à l'autre dans le même tour.",
    "<h2>Exemple en deux tours</h2>",
    `<figure class="exemple-regles">${exemple("Un trajet part du Port, atteint l'île E vers l'est, puis l'île G au sud. Une balise est posée sur chacune des deux îles.")}<figcaption>Dans chaque rond, le coût du pas.</figcaption></figure>`,
    `<ol><li>Un Courant posé à droite du Port souffle vers l'est. Le trajet va du Port à l'île E. Il reste ${r("elan-1")} élan. La balise et les deux îles reliées, Port compris, donnent ${r("exemple-1")} points.</li><li>Un deuxième Courant, posé sous l'île E, mène à l'île G. Il reste ${r("elan-2")} élan. Avec une deuxième balise et trois îles reliées, le total passe à ${r("exemple-2")} points.</li></ol>`,
    `Si un autre équipage arrive ensuite sur l'île E, votre balise vous rapporte encore : ${r("exemple-3")} points.`,
    `Et si vous vous étiez arrêté dans le ciel entre le Port et l'île E, pour y arriver au tour suivant ? La balise compterait, pas la liaison : ${r("exemple-arret")} points seulement.`,
    "<h2>Fin et égalités</h2>", "Après le dernier tour, le plus grand nombre de points gagne. En cas d'égalité, on compare le nombre de balises, puis l'élan restant. Si tout est égal, la victoire est partagée.",
    "<h2>Absence</h2>", "À plusieurs, chaque tour dure au plus 60 secondes. Passé ce délai, un coup est joué à votre place : il pose un vent et votre équipage reste où il est. Après 3 tours de suite joués ainsi, l'automate prend votre place. Vous pouvez la reprendre dès votre retour. Seul, il n'y a pas de limite.",
  ]))
  : page("guide", "en", `${NOM} rules`, `${NOM}'s rules on one page: place a wind, then move or wait.`, paragraphes([
    "<h1>Rules</h1>",
    "<h2>Goal</h2>", "Finish with the most points. You earn them by leaving beacons on islands, and by linking those islands together.",
    "<h2>At the start</h2>",
    `Every crew is at the Harbour, in the middle of the board, with ${r("energies")} momentum. You can never have more than ${r("energie_max")}.`,
    `Each crew plays ${r("tours-2")} turns with two players, ${r("tours-3")} with three and ${r("tours-4")} with four. Alone, you play as with two, against the computer.`,
    `The bag holds ${r("tuiles")} winds: ${r("tuiles-brise")} Currents, ${r("tuiles-fourche")} Forks and ${r("tuiles-tourbillon")} Whirlwinds. Three are on show, the same for everyone. The one you choose is replaced at the end of the turn.`,
    "<h2>A turn</h2>",
    `<ol><li><strong>Place a wind</strong> on a sky space, facing the way you choose. Not allowed: the Harbour, islands, spaces holding a crew and the space of the wind placed just before. A wind already there is replaced.</li><li><strong>Go or stay.</strong> Going costs momentum. Staying gives ${r("gain_conserver")} back.</li></ol>`,
    "<h2>What a route costs</h2>",
    "You move from space to space. The cost of each step depends on the space you leave. One notch is a sixth of a turn, as with the buttons that turn the wind.",
    couts("Momentum spent to leave a space", ["Space you leave", "With the wind", "One notch off", "Two notches off", "Against the wind"], ["Current", "Fork", "Whirlwind", "Harbour, island or sky without wind"], "not allowed", "in every direction", "–"),
    "A Fork blows in two neighbouring directions, so you are never straight against it. A route never uses the same space twice. It may end in the sky, or on a space that is already occupied.",
    "<h2>Beacons</h2>",
    `Reaching or crossing an island leaves your beacon there, only once: ${r("points_balise")} points. Every other crew that already had a beacon on that island then earns ${r("points_presence")} point. Beacons are never removed.`,
    "<h2>Links</h2>",
    `Two islands met one after the other on the same route are linked for you, until the end. The island you start from counts. Your largest linked group earns ${r("points_ile")} points per island. Without a link, it earns nothing.`,
    "<strong>The Harbour</strong> counts as an island for links, but takes no beacon.",
    "<strong>Stopping in the sky breaks the link.</strong> You have to go from one island to the other in the same turn.",
    "<h2>Example in two turns</h2>",
    `<figure class="exemple-regles">${exemple("A route leaves the Harbour, reaches island E to the east, then island G to the south. A beacon is placed on each of the two islands.")}<figcaption>Each circle shows the cost of the step.</figcaption></figure>`,
    `<ol><li>A Current placed to the right of the Harbour blows east. The route goes from the Harbour to island E. Momentum left: ${r("elan-1")}. The beacon and the two linked islands, Harbour included, give ${r("exemple-1")} points.</li><li>A second Current, placed below island E, leads to island G. Momentum left: ${r("elan-2")}. With a second beacon and three linked islands, the total goes up to ${r("exemple-2")} points.</li></ol>`,
    `If another crew then reaches island E, your beacon earns again: ${r("exemple-3")} points.`,
    `And what if you had stopped in the sky between the Harbour and island E, to get there on your next turn? The beacon would count, but not the link: only ${r("exemple-arret")} points.`,
    "<h2>End and ties</h2>", "After the last turn, the most points wins. If there is a tie, we compare the number of beacons, then the momentum left. If everything is equal, the win is shared.",
    "<h2>Being away</h2>", "With several players, each turn lasts at most 60 seconds. After that, a move is played for you: it places a wind and your crew stays where it is. After 3 turns in a row played this way, the computer takes your seat. You can take it back as soon as you return. Alone, there is no limit.",
  ]));

export const methode = (langue: Langue): string => langue === "fr"
  ? page("methode", "fr", `Méthode de ${NOM}`, `Comment ${NOM} tire au sort, juge les coups et garde les parties.`, paragraphes([
    "<h1>Méthode</h1>",
    "<h2>Hasard vérifiable</h2>", "Le serveur tire une graine secrète au lancement. La carte, l'ordre de jeu et l'ordre des tuiles en découlent. Elle est révélée à la fin : la relecture rejoue toute la partie à partir d'elle et n'est montrée que si le résultat est identique.",
    "<h2>Un seul arbitre</h2>", "Le serveur juge chaque coup ; la page ne fait qu'afficher ce qu'il envoie. Un coup est enregistré avant d'être montré : une coupure ne fait pas perdre un coup déjà vu.",
    "<h2>Automate</h2>", "Il compare des coups possibles à partir de ce que tout le monde voit. Il ne connaît ni la graine ni la prochaine tuile. Ce n'est pas une intelligence artificielle entraînée.",
    "<h2>Équilibre</h2>", "Ces chiffres viennent de programmes qui jouent entre eux. Aucune mesure n'a été faite avec de vraies personnes.",
    "<strong>L'automate Normal</strong> est celui du jeu. À deux, opposé à lui-même sur 2 000 parties, le premier à jouer gagne 49,9 %, 17,6 % ou 82,0 % des parties selon la carte. Cet automate joue toujours pareil dans la même situation : en comptant ensemble la carte, les scores et le nombre de tours passés sur place, ces 2 000 parties ne finissent que de 29 façons différentes. Les suites de coups qui y mènent, elles, sont bien plus variées.",
    "<strong>Un programme d'essai</strong>, plus fort, a servi à choisir le nombre de tours. On ne le rencontre pas dans le jeu. À deux, opposé à lui-même sur 1 000 parties, le premier à jouer en gagne 47 %, et 45 %, 38 % ou 60 % selon la carte. À trois, sur 500 parties, la deuxième place gagne 43 % des parties au lieu d'un tiers.",
    "La carte et l'ordre de jeu sont tirés au sort. L'avantage d'une place sur une carte n'est pas corrigé.",
    "<h2>Données</h2>", "Aucun compte, aucun nom libre, aucun outil de mesure d'audience. Votre navigateur garde un jeton, qui prouve votre place, et les codes de vos derniers salons. Il garde aussi un coup envoyé tant que le serveur ne l'a pas confirmé, pour le renvoyer après une coupure, et le fait que vous avez passé l'explication de la partie guidée. Si vous utilisez le bouton qui change de plateau, il retient votre choix, à plat ou en relief. Le jeu lit votre adresse seulement pour limiter les abus. Il ne l'enregistre pas ; le serveur web peut la noter dans son journal en cas de panne ou de connexion coupée.",
    // Durées comparées à celles du serveur par test.sh.
    "Un salon qui n'est pas lancé est effacé après 30 minutes sans personne, une partie commencée après 24 heures sans personne. Une partie finie est gardée 30 jours ; pendant ce temps, toute personne qui a le lien de sa relecture peut la voir. Ce qui est effacé du jeu peut rester encore environ deux semaines dans les sauvegardes.",
    "<h2>Limite</h2>", "Si la version des règles change, les parties en cours sont fermées et les anciennes relectures ne s'ouvrent plus. Si seul un nombre change (tours, élan, points), les parties déjà lancées gardent les leurs : elles se finissent et se revoient comme avant.",
  ]))
  : page("methode", "en", `How ${NOM} works`, `How ${NOM} draws at random, judges moves and keeps games.`, paragraphes([
    "<h1>Method</h1>",
    "<h2>Randomness you can check</h2>", "The server draws a secret seed when the game starts. The map, the playing order and the order of the tiles all come from it. It is revealed at the end: the replay plays the whole game again from it, and is only shown if the result is identical.",
    "<h2>One referee</h2>", "The server judges every move; the page only shows what it sends. A move is saved before it is shown: losing the connection never loses a move you have seen.",
    "<h2>Computer player</h2>", "It compares possible moves using only what everyone can see. It knows neither the seed nor the next tile. It is not a trained artificial intelligence.",
    "<h2>Balance</h2>", "These figures come from programs playing against each other. Nothing has been measured with real people.",
    "<strong>The Normal computer player</strong> is the one in the game. With two players, facing itself over 2,000 games, the first to play wins 49.9%, 17.6% or 82.0% of games depending on the map. It always plays the same way in the same situation: counting the map, the scores and the number of turns spent staying put together, these 2,000 games end in only 29 different ways. The series of moves that lead there are far more varied.",
    "<strong>A stronger test program</strong> was used to choose the number of turns. You never meet it in the game. With two players, facing itself over 1,000 games, the first to play wins 47% of them, and 45%, 38% or 60% depending on the map. With three players, over 500 games, second place wins 43% of games instead of a third.",
    "The map and the playing order are drawn at random. The advantage of a place on a given map is not corrected.",
    "<h2>Data</h2>", "No account, no free-text name, no audience tracking. Your browser keeps a token, which proves your seat, and the codes of your latest rooms. It also keeps a move you sent until the server confirms it, to send it again after a lost connection, and the fact that you skipped the explanation in the guided game. If you use the button that switches boards, it remembers your choice, flat or 3D. The game reads your address only to limit abuse. It does not store it; the web server may write it to its log when something fails or a connection is cut.",
    "A room that has not started is deleted after 30 minutes with nobody in it, a game in progress after 24 hours with nobody in it. A finished game is kept for 30 days; during that time, anyone who has the link to its replay can watch it. What is deleted from the game can stay in the backups for about two more weeks.",
    "<h2>Limit</h2>", "If the version of the rules changes, games in progress are closed and older replays no longer open. If only a number changes (turns, momentum, points), games already started keep their own: they can be finished and replayed as before.",
  ]));
