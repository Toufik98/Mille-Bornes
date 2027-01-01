/** Écrit les pages dans dist/, à côté des modules compilés par tsc. */
import { cpSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { absente, guide, jeu, methode } from "./pages.ts";

const dist = join(import.meta.dirname, "dist");
cpSync(join(import.meta.dirname, "public"), dist, { recursive: true });
const modules = readdirSync(join(dist, "app")).filter((f) => f.endsWith(".js")).sort();
const ecrire = (chemin: string, html: string) => {
  mkdirSync(dirname(join(dist, chemin)), { recursive: true });
  writeFileSync(join(dist, chemin), html);
};
ecrire("index.html", jeu("fr", modules));
ecrire("en/index.html", jeu("en", modules));
ecrire("guide/index.html", guide("fr"));
ecrire("en/guide/index.html", guide("en"));
ecrire("methode/index.html", methode("fr"));
ecrire("en/method/index.html", methode("en"));
ecrire("404.html", absente("fr"));
ecrire("en/404.html", absente("en"));
cpSync(join(import.meta.dirname, "node_modules/three/LICENSE"), join(dist, "app/vue3d/LICENSE.txt"));
