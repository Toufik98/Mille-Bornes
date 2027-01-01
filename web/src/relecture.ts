/** Partie finie, revue coup par coup avec la même vue que la partie. */
import { annonces, type Ecran, nomsDesSieges, type Page, tableauDesScores } from "./communs.ts";
import type { Relecture } from "./contrat.ts";
import { ecrire, el, remplir } from "./dom.ts";
import { lireRelecture, Refus } from "./liaison.ts";
import { suivre } from "./partie.ts";
import { direCoup, direDepartage, direRefus } from "./textes.ts";
import type { FabriqueVue, VuePlateau } from "./vue.ts";

export function ouvrirRelecture(racine: HTMLElement, page: Page, id: string, creerVue: FabriqueVue): Ecran {
  const { t } = page;
  let vuePlateau: VuePlateau | null = null;
  let ferme = false;
  const titre = el("h1", { tabindex: -1 }, t.relecture);
  const etat = el("p", { role: "status" }, t.chargement);
  const corps = el("div", { class: "corps" });
  racine.dataset.ecran = "relecture";
  document.title = `${t.relecture} · ${t.titre}`;
  remplir(racine, titre, etat, corps, el("p", {}, el("a", { href: page.adresse(""), onclick: suivre(page, "") }, t.accueil)));

  function montrer(partie: Relecture): void {
    const total = partie.etapes.length;
    let ici = 0;
    const coup = el("p"), voix = annonces();
    // Une seule voix : l'étape et son coup sont dits ensemble.
    etat.removeAttribute("role");
    const scores = el("div", { class: "scores" });
    const plateau = el("div");
    const bouton = (texte: string, vers: () => number) => el("button", { type: "button", onclick: () => aller(vers()) }, texte);
    const arriere = [bouton(t.debut, () => 0), bouton(t.precedent, () => ici - 1)];
    const avant = [bouton(t.suivant, () => ici + 1), bouton(t.dernier, () => total)];
    const jour = new Date(partie.expire_le * 1000).toLocaleDateString(page.langue, { dateStyle: "long" });
    remplir(corps, el("div", { class: "choix" }, ...arriere, ...avant), plateau, coup, scores, voix.racine,
      el("h2", {}, t.preuve), el("p", {}, t.preuveTexte, " ", t.expire(jour)),
      el("dl", {}, el("dt", {}, t.graine), el("dd", {}, el("code", {}, partie.graine)), el("dt", {}, t.empreinte), el("dd", {}, el("code", {}, partie.empreinte))));
    vuePlateau = creerVue(plateau, t, { jouer() {}, apercu: () => Promise.resolve(null) });

    function aller(vers: number): void {
      const pas = vers === ici + 1;
      ici = Math.max(0, Math.min(total, vers));
      const etape = ici ? partie.etapes[ici - 1]! : null;
      const vue = etape?.vue ?? partie.depart;
      const noms = nomsDesSieges(page, vue, null);
      ecrire(etat, `${t.etape(ici, total)}.`);
      const resultat = vue.fin ? [t.gagnant(vue.fin.gagnants.map((g) => noms[g]!)), direDepartage(t, vue)] : [];
      // Sous le plateau : une phrase plus ou moins longue ne déplace ni lui, ni les boutons.
      ecrire(coup, [...resultat, etape && direCoup(t, etape.evenements, noms, (ici - 1) % vue.joueurs.length, etape.origine, vue.iles)].filter(Boolean).join(" "));
      voix.dire(`${etat.textContent} ${coup.textContent}`);
      remplir(scores, tableauDesScores(page, vue, noms, null));
      // aria-disabled plutôt que disabled : le bouton qu'on vient d'activer garde le focus.
      for (const b of arriere) b.setAttribute("aria-disabled", String(ici === 0));
      for (const b of avant) b.setAttribute("aria-disabled", String(ici === total));
      vuePlateau!.afficher({ seq: ici, vue, regles: partie.regles, siege: null, noms, jouable: false });
      if (pas && etape) vuePlateau!.animer(etape.evenements);
    }
    aller(0);
  }

  lireRelecture(id).then(
    (partie) => { if (!ferme) montrer(partie); },
    (erreur) => ecrire(etat, direRefus(t, erreur instanceof Refus ? erreur.code : "autre")),
  );
  titre.focus();
  return {
    fermer() {
      ferme = true;
      vuePlateau?.detruire();
    },
  };
}
