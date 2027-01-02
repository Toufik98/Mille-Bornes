"""Simulation d'équilibre de Rafalune : joue des parties entre automates et les compte.

    python outils/simuler.py jouer --dossier D --reglages actuel,t9 --cas places --parties 2000
    python outils/simuler.py bilan --dossier D
    python outils/simuler.py durees --reglages actuel

Chaque cas a son fichier, une ligne par partie. Relancer la même commande reprend
où elle s'était arrêtée ; `--duree` borne chaque lancement. La partie numéro i a pour
graine i sur 32 chiffres hexadécimaux : elle est rejouable à partir de son numéro.
"""

import argparse
import json
import sys
import time
from collections import Counter
from dataclasses import replace
from functools import partial
from hashlib import sha256
from itertools import combinations
from math import sqrt
from multiprocessing import Pool
from pathlib import Path

RACINE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(RACINE))

from app import automate
from app.moteur import (
    ARRIVANT,
    Reglages,
    appliquer,
    nouvelle,
    tirage_automate,
    vue,
)
from app.moteur.chemins import compter_trajets
from app.moteur.partie import tirage
from app.moteur.reglages import TOURS

EQUIPAGES = ("Alizé", "Bora", "Cierzo", "Mistral")
SOURCES = ("app/automate.py", "app/moteur/chemins.py", "app/moteur/partie.py",
           "app/moteur/plateau.py", "app/moteur/reglages.py")

# --- Réglages comparés --------------------------------------------------------
# Un nom se compose : t8 = 8 tours chacun (à 2 joueurs seulement), c1 = Conserver
# à +1, arr = +1 à l'arrivant, p2 = +2 au lieu de +1 par balise rejointe,
# l1 = +1 par île reliée au lieu de +2, m5 = 5 énergies au plus,
# e34 = énergies de départ par place (un chiffre par joueur).


def lire_reglages(nom, nombre):
    options = {"tours_par_joueur": TOURS[nombre]}
    for partie in nom.split("+"):
        if partie == "actuel":
            continue
        if partie == "arr":
            options["beneficiaire"] = ARRIVANT
        elif partie[0] == "t":
            if nombre == 2:
                options["tours_par_joueur"] = int(partie[1:])
        elif partie[0] == "c":
            options["gain_conserver"] = int(partie[1:])
        elif partie[0] == "p":
            options["points_presence"] = int(partie[1:])
        elif partie[0] == "l":
            options["points_ile"] = int(partie[1:])
        elif partie[0] == "m":
            options["energie_max"] = int(partie[1:])
        elif partie[0] == "e" and len(partie) == nombre + 1:
            options["energies"] = tuple(int(x) for x in partie[1:])
        else:
            raise SystemExit(f"réglage inconnu : {partie}")
    return Reglages(**options)


# --- Stratégies simples -------------------------------------------------------
# Elles choisissent parmi les mêmes coups que l'automate (poses à 2 cases au plus,
# trajets les moins chers) et ne diffèrent que par la note. Aucune ne prévoit la
# riposte, sauf le Bloqueur.

TOUS = 10**6


def _gain_propre(position, chaine):
    moi = position.siege
    gagnes, balises, liaisons, _ = position.effet(moi, chaine, position.balises)
    groupe = automate.plus_grand_groupe
    gain = gagnes + position.reglages.points_ile * (
        groupe(liaisons) - groupe(position.liaisons[moi])
    )
    return gain, balises


def _chasseur(position, visees):
    """Va vers les îles visées (masque) ; à défaut, vers les autres."""
    miennes = position.balises[position.siege]

    def noter(chaine, arrivee):
        gain, balises = _gain_propre(position, chaine)
        note = 4 * gain
        if position.dernier_tour:
            return note, None
        note += 12 * ((balises & ~miennes) & visees).bit_count()
        restantes = visees & ~balises
        return note, ~restantes if restantes else balises

    return automate.candidats(position, 1, noter)[0][0]


def _iles_des_autres(position):
    masque = 0
    for siege, balises in enumerate(position.balises):
        if siege != position.siege:
            masque |= balises
    return masque & ~0b11  # sans le Port


def pionnier(position):
    return _chasseur(position, 0b1111111100 & ~_iles_des_autres(position))


def suiveur(position):
    return _chasseur(position, _iles_des_autres(position))


def _partir(position):
    """Meilleur départ pour son propre score, ou None si aucune île n'est accessible."""
    def noter(chaine, arrivee):
        gain, balises = _gain_propre(position, chaine)
        return 4 * gain, balises

    return next((c for c in automate.candidats(position, TOUS, noter)[0] if c.pas), None)


def _rester(position):
    return next(c for c in automate.candidats(position, TOUS)[0] if not c.pas)


def econome(position):
    plein = position.energies[position.siege] >= position.reglages.energie_max
    depart = _partir(position) if plein or position.dernier_tour else None
    return depart or _rester(position)


def fonceur(position):
    return _partir(position) or _rester(position)


def bloqueur(position):
    """Pose près du joueur suivant ; la riposte pèse quatre fois plus que pour Normal."""
    if position.suivant is None:
        return automate.candidats(position, 1)[0][0]
    memo, meilleur = {}, None
    for c in automate.candidats(position, 200, autour=position.cases[position.suivant])[0]:
        cle = (8 * automate.riposte(position, c, memo)[0] - c.note, c.pose, c.cle)
        if meilleur is None or cle < meilleur[0]:
            meilleur = (cle, c)
    # Équipages voisins d'îles : il peut n'y avoir aucune pose permise à 2 cases.
    return meilleur[1] if meilleur else automate.candidats(position, 1)[0][0]


def facile_varie(position, tirage):
    """Variante de Facile, à l'essai : l'un des 3 meilleurs trajets différents.

    Les 3 meilleurs coups de Facile ne diffèrent souvent que par la pose.
    """
    choix = {}
    for c in automate.candidats(position, TOUS)[0]:
        choix.setdefault((c.pas, c.suite), c)
        if len(choix) == 3:
            break
    choix = list(choix.values())
    return choix[tirage % len(choix)]


LARGEUR_TEMOIN, NIVEAUX_TEMOIN = 20, 5


def temoin(etat):
    """Joueur témoin : recherche en largeur de 20 sur 5 tours de jeu.

    Réservé à la simulation. Ses propres tours gardent les 20 meilleures suites ;
    les adversaires jouent le coup de meilleure note. Il ne connaît pas le sac :
    il en imagine un ordre, à partir du seul compte public.
    """
    moi = etat.actif
    sac = sorted(etat.sac)
    for i in range(len(sac) - 1, 0, -1):
        j = tirage(etat.graine, "temoin", 100 * etat.joues + i, i + 1)
        sac[i], sac[j] = sac[j], sac[i]
    suites = [(replace(etat, sac=tuple(sac), graine="imaginée"), None)]
    rangees = False
    for _ in range(NIVEAUX_TEMOIN):
        if suites[0][0].gagnants is not None:
            break
        if suites[0][0].actif != moi:
            reponses = []
            for courant, premier in suites:
                position = automate.Position(vue(courant), courant.reglages)
                reponse = automate.candidats(position, 1)[0][0]
                suivant, _ = appliquer(courant, automate.en_coup(position, reponse))
                reponses.append((suivant, premier))
            suites, rangees = reponses, False
            continue
        essais = []
        for rang, (courant, _) in enumerate(suites):
            position = automate.Position(vue(courant), courant.reglages)
            par_trajet = Counter()
            for c in automate.candidats(position, 100)[0]:
                par_trajet[c.suite, c.pas] += 1
                if par_trajet[c.suite, c.pas] <= 5:  # sinon 20 poses pour un seul trajet
                    essais.append((-c.note, rang, c.pose, c.cle, position, c))
        essais.sort(key=lambda e: e[:4])
        prolongees = []
        for _, rang, _, _, position, c in essais[:LARGEUR_TEMOIN]:
            courant, premier = suites[rang]
            coup = automate.en_coup(position, c)
            prolongees.append((appliquer(courant, coup)[0], premier or coup))
        suites, rangees = prolongees, True
    if rangees and suites[0][0].gagnants is None:
        return suites[0][1]

    def bilan(suite):
        fin, _ = suite
        totaux = [j["score"]["total"] for j in vue(fin)["joueurs"]]
        energie = 0 if fin.gagnants is not None else fin.joueurs[moi].energie
        adverse = max(t for s, t in enumerate(totaux) if s != moi)
        return 4 * (totaux[moi] - adverse) + 2 * energie

    return max(suites, key=bilan)[1]


STRATEGIES = {
    "pionnier": pionnier, "suiveur": suiveur, "econome": econome,
    "fonceur": fonceur, "bloqueur": bloqueur,
}


def decider(etat, nom):
    """(coup, coups notés, ripostes notées)."""
    if nom in automate.NIVEAUX:
        return automate.analyser(vue(etat), etat.reglages, nom, tirage_automate(etat))
    if nom == "temoin":
        return temoin(etat), 0, 0
    position = automate.Position(vue(etat), etat.reglages)
    if nom == "facile_varie":
        return automate.en_coup(position, facile_varie(position, tirage_automate(etat))), 0, 0
    return automate.en_coup(position, STRATEGIES[nom](position)), 0, 0


# --- Parties --------------------------------------------------------------------

def graine(numero):
    return f"{numero:032x}"


def jouer(numero, nom_reglages, sieges, premier):
    """Une partie : les places tournent d'un cran à chaque numéro si les rôles diffèrent.

    Rend un dictionnaire dont les listes suivent les places (ordre de jeu) :
    r rôles décalés de ce nombre, g gagnants, s scores, c tours Conserver,
    k carte, h tour du joueur où sa 8e île est balisée (0 : jamais), m places en tête à
    mi-partie, e et t plus grands nombres de coups notés, sans et avec les ripostes.
    """
    nombre = len(sieges)
    decalage = (numero - premier) % nombre if len(set(sieges)) > 1 else 0
    roles = sieges[decalage:] + sieges[:decalage]
    etat = nouvelle(graine(numero), EQUIPAGES[:nombre], lire_reglages(nom_reglages, nombre))
    conserves, complet, tete, notes, avec_ripostes = [0] * nombre, [0] * nombre, [], 0, 0
    while etat.gagnants is None:
        siege = etat.actif
        coup, etudes, ripostes = decider(etat, roles[siege])
        notes, avec_ripostes = max(notes, etudes), max(avec_ripostes, etudes + ripostes)
        conserves[siege] += not coup["trajet"]
        etat, _ = appliquer(etat, coup)
        if not complet[siege] and etat.joueurs[siege].balises.bit_count() == 9:
            complet[siege] = (etat.joues - 1) // nombre + 1
        if etat.joues == etat.total // 2:
            totaux = [j["score"]["total"] for j in vue(etat)["joueurs"]]
            tete = [s for s, t in enumerate(totaux) if t == max(totaux)]
    return {
        "i": numero, "k": etat.carte, "r": decalage, "g": list(etat.gagnants),
        "s": [j["score"]["total"] for j in vue(etat)["joueurs"]],
        "c": conserves, "h": complet, "m": tete, "e": notes, "t": avec_ripostes,
    }


def empreinte_code():
    """Un fichier de résultats n'est repris que si le code joué n'a pas changé."""
    calcul = sha256()
    for source in SOURCES:
        calcul.update((RACINE / source).read_bytes())
    texte = Path(__file__).read_text(encoding="utf-8")
    calcul.update(texte[texte.index("# --- Stratégies"):texte.index("# --- Parties")].encode())
    return calcul.hexdigest()[:12]


def lister(cas, nom_reglages):
    """Rôles des cas demandés."""
    resultat = []
    for nom in cas.split(","):
        if nom == "places":
            resultat += [("normal",) * n for n in (2, 3, 4)]
        elif nom in ("places2", "places3", "places4"):
            resultat.append(("normal",) * int(nom[-1]))
        elif nom in ("faciles2", "faciles3", "faciles4"):
            resultat.append(("facile",) * int(nom[-1]))
        elif nom in ("varies2", "varies3", "varies4"):
            resultat.append(("facile_varie",) * int(nom[-1]))
        elif nom == "niveaux":
            resultat.append(("normal", "facile"))
        elif nom == "temoin":
            resultat.append(("temoin", "normal"))
        elif nom in ("temoins3", "temoins4"):
            resultat.append(("temoin",) * int(nom[-1]))
        elif nom == "temoins":
            resultat += [("temoin", "temoin"), ("temoin", "econome"), ("temoin", "pionnier")]
        elif nom == "variante":
            resultat.append(("normal", "facile_varie"))
        elif nom == "strategies":
            resultat += [(s, "normal") for s in STRATEGIES]
            resultat += list(combinations(STRATEGIES, 2))
        else:
            raise SystemExit(f"cas inconnu : {nom}")
    return [(nom_reglages, roles) for roles in resultat]


def commande_jouer(options):
    fin = time.monotonic() + options.duree
    dossier = Path(options.dossier)
    dossier.mkdir(parents=True, exist_ok=True)
    code = empreinte_code()
    cas = [c for r in options.reglages.split(",") for c in lister(options.cas, r)]
    with Pool(options.processus) as pool:
        for nom, roles in cas:
            fichier = dossier / f"{nom}.{'-'.join(roles)}.jsonl"
            entete = {
                "reglages": lire_reglages(nom, len(roles)).en_dict(), "nom": nom,
                "roles": roles, "premier": options.premier, "code": code,
            }
            faites = 0
            if fichier.exists():
                lignes = fichier.read_text(encoding="utf-8").splitlines()
                if json.loads(lignes[0]) != json.loads(json.dumps(entete)):
                    raise SystemExit(f"{fichier.name} : autre code ou autres graines, à retirer")
                faites = len(lignes) - 1
            else:
                fichier.write_text(json.dumps(entete) + "\n", encoding="utf-8")
            numeros = range(options.premier + faites, options.premier + options.parties)
            travail = partial(jouer, nom_reglages=nom, sieges=roles, premier=options.premier)
            with fichier.open("a", encoding="utf-8") as sortie:
                for debut in range(0, len(numeros), 100):
                    if time.monotonic() > fin:
                        print(f"arrêt au temps prévu ({fichier.name}) : relancer pour finir")
                        return 3
                    for ligne in pool.map(travail, numeros[debut:debut + 100], chunksize=10):
                        sortie.write(json.dumps(ligne, separators=(",", ":")) + "\n")
                    sortie.flush()
    print("terminé")
    return 0


# --- Bilan ------------------------------------------------------------------------

def moyenne(valeurs):
    """(moyenne, marge à 95 %) en pourcentage."""
    n = len(valeurs)
    if n < 2:
        return 0.0, 0.0
    m = sum(valeurs) / n
    variance = sum((v - m) ** 2 for v in valeurs) / (n - 1)
    return 100 * m, 196 * sqrt(variance / n)


def ecrire(couple):
    return f"{couple[0]:.1f} ± {couple[1]:.1f}"


def commande_bilan(options):
    for fichier in sorted(Path(options.dossier).glob("*.jsonl")):
        entete, *parties = map(json.loads, fichier.read_text(encoding="utf-8").splitlines())
        roles, n = entete["roles"], len(parties)
        if not n:
            continue
        nombre = len(roles)
        tours = entete["reglages"]["tours_par_joueur"]
        part = [[(s in p["g"]) / len(p["g"]) for p in parties] for s in range(nombre)]
        resume = {
            "cas": fichier.stem, "parties": n,
            "graines": f"{parties[0]['i']}-{parties[-1]['i']}",
            "places": [ecrire(moyenne(v)) for v in part],
        }
        if len(set(roles)) > 1:
            resume["victoires"] = {
                role: ecrire(moyenne([part[(k - p["r"]) % nombre][x] for x, p in
                                      enumerate(parties)]))
                for k, role in enumerate(roles)
            }
        resume["places par carte"] = {
            carte: [
                round(100 * sum(part[s][x] for x in choisies) / len(choisies), 1)
                for s in range(nombre)
            ]
            for carte in (1, 2, 3)
            if (choisies := [x for x, p in enumerate(parties) if p["k"] == carte])
        }
        # Deux parties de même carte, scores et tours Conserver : presque la même partie.
        resume["fins distinctes"] = len({(p["k"], *p["s"], *p["c"]) for p in parties})
        resume["conserver"] = {
            role: round(100 * sum(
                p["c"][(k - p["r"]) % nombre] for p in parties
            ) / (n * tours), 1)
            for k, role in enumerate(roles)
        }
        avant = [any(0 < h < tours for h in p["h"]) for p in parties]
        resume["8 iles avant dernier tour"] = ecrire(moyenne(avant))
        complets = sorted(h for p in parties for h in p["h"] if h)
        if complets:
            resume["8e ile (part, premier, mediane)"] = [
                round(100 * len(complets) / (n * nombre), 1), complets[0],
                complets[len(complets) // 2],
            ]
        seuls = [p for p in parties if len(p["m"]) == 1]
        resume["tete a mi-partie gagne"] = ecrire(moyenne(
            [(p["m"][0] in p["g"]) / len(p["g"]) for p in seuls]
        )) + f" ({len(seuls)} parties)"
        scores = [p["s"] for p in parties]
        resume["score moyen"] = [round(sum(s[k] for s in scores) / n, 1) for k in range(nombre)]
        resume["ecart moyen"] = round(
            sum(max(s) - sorted(s)[-2] for s in scores) / n, 1
        )
        resume["partagees"] = round(100 * sum(len(p["g"]) > 1 for p in parties) / n, 1)
        resume["etats max"] = [max(p["e"] for p in parties), max(p["t"] for p in parties)]
        print(json.dumps(resume, ensure_ascii=False))
    return 0


def commande_durees(options):
    """Durée d'un coup (vue comprise), et plus grand nombre de trajets rencontré."""
    for nombre in (2, 3, 4):
        reelles, calcul, trajets = [], [], 0
        for numero in range(options.premier, options.premier + options.parties):
            etat = nouvelle(
                graine(numero), EQUIPAGES[:nombre], lire_reglages(options.reglages, nombre)
            )
            while etat.gagnants is None:
                debut, debut_calcul = time.perf_counter(), time.process_time()
                coup = decider(etat, options.role)[0]
                reelles.append(time.perf_counter() - debut)
                calcul.append(time.process_time() - debut_calcul)
                siege = etat.actif
                joueur = etat.joueurs[siege]
                etat, _ = appliquer(etat, coup)
                if options.trajets:
                    trajets = max(
                        trajets, compter_trajets(etat.tuiles, joueur.case, joueur.energie)
                    )
        reelles.sort()
        calcul.sort()
        print(json.dumps({
            "role": options.role, "joueurs": nombre, "coups": len(reelles),
            "reel ms (mediane, 95e, max)": [
                round(1000 * reelles[int(len(reelles) * p)], 2) for p in (0.5, 0.95)
            ] + [round(1000 * reelles[-1], 2)],
            "calcul ms (mediane, 95e, max)": [
                round(1000 * calcul[int(len(calcul) * p)], 2) for p in (0.5, 0.95)
            ] + [round(1000 * calcul[-1], 2)],
            "trajets max": trajets if options.trajets else "non mesuré",
        }, ensure_ascii=False))
    return 0


def principal():
    analyseur = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    commandes = analyseur.add_subparsers(required=True)
    c = commandes.add_parser("jouer", help="joue ou reprend des parties")
    c.add_argument("--dossier", required=True)
    c.add_argument("--reglages", default="actuel", help="noms séparés par des virgules")
    c.add_argument("--cas", default="places", help="places, places2 à 4, faciles2 à 4, varies2 à 4, niveaux, variante, temoin, temoins, temoins3, temoins4, strategies")
    c.add_argument("--parties", type=int, default=400)
    c.add_argument("--premier", type=int, default=0, help="première graine")
    c.add_argument("--duree", type=int, default=480, help="secondes, au plus")
    c.add_argument("--processus", type=int, default=2)
    c.set_defaults(fonction=commande_jouer)
    c = commandes.add_parser("bilan", help="résume les fichiers d'un dossier")
    c.add_argument("--dossier", required=True)
    c.set_defaults(fonction=commande_bilan)
    c = commandes.add_parser("durees", help="mesure la durée d'un coup, sur un seul processus")
    c.add_argument("--reglages", default="actuel")
    c.add_argument("--parties", type=int, default=100)
    c.add_argument("--premier", type=int, default=0)
    c.add_argument("--role", default="normal", help="normal, facile, temoin ou une stratégie")
    c.add_argument("--trajets", action="store_true", help="compte aussi les trajets (lent)")
    c.set_defaults(fonction=commande_durees)
    options = analyseur.parse_args()
    return options.fonction(options)


if __name__ == "__main__":
    sys.exit(principal())
