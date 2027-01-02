/** Écrit les pages dans dist/, à côté des modules compilés par tsc. */
import { cpSync, existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { absente, guide, jeu, methode } from "./pages.ts";

const dist = join(import.meta.dirname, "dist");
cpSync(join(import.meta.dirname, "public"), dist, { recursive: true });
// La vue en relief n'est chargée que si on la demande : elle n'est pas annoncée au navigateur.
const RELIEF = "vue3d/index.js";
const modules = readdirSync(join(dist, "app"), { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".js") && !f.startsWith("vue3d")).sort();
const relief = existsSync(join(dist, "app", RELIEF));
const avecRelief = (html: string) => relief ? html.replace('src="app/main.js"', `src="app/main.js" data-relief="./${RELIEF}"`) : html;
const ecrire = (chemin: string, html: string) => {
  mkdirSync(dirname(join(dist, chemin)), { recursive: true });
  writeFileSync(join(dist, chemin), html);
};
ecrire("index.html", avecRelief(jeu("fr", modules)));
ecrire("en/index.html", avecRelief(jeu("en", modules)));
ecrire("guide/index.html", guide("fr"));
ecrire("en/guide/index.html", guide("en"));
ecrire("methode/index.html", methode("fr"));
ecrire("en/method/index.html", methode("en"));
ecrire("404.html", absente("fr"));
ecrire("en/404.html", absente("en"));
cpSync(join(import.meta.dirname, "node_modules/three/LICENSE"), join(dist, "app/vue3d/LICENSE.txt"));
