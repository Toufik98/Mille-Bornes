"""Automate : comparé à un calcul naïf, plafond d'états, reproductibilité."""

from dataclasses import replace
from functools import cache

import pytest
from outils_moteur import (
    EQUIPAGES,
    graine,
    partie_au_hasard,
    pas_permis,
    tous_les_trajets,
)

from app import automate
from app.moteur import (
    ARRIVANT,
    PRESENTS,
    Reglages,
    appliquer,
    nouvelle,
    partie,
    reglages_par_defaut,
    tirage_automate,
    vue,
)
from app.moteur.plateau import CASES, DISTANCE, ILES, NUMERO, PORT, RANG


def note_naive(etat, apres):
    """Note de JEU-regles.md, calculée sur l'état rendu par le moteur."""
    siege = etat.actif
    totaux = [j["score"]["total"] for j in vue(apres)["joueurs"]]
    ecart = 4 * (totaux[siege] - max(t for s, t in enumerate(totaux) if s != siege))
    if etat.joues + len(etat.joueurs) >= etat.total:
        return ecart
    moi = apres.joueurs[siege]
    numeros = NUMERO[etat.carte]
    restantes = [i for i in ILES[etat.carte] if not moi.balises >> numeros[i] & 1]
    couts = couts_naifs(apres.tuiles, moi.case)
    return ecart + 2 * moi.energie - min([6, *(couts[i] for i in restantes)] if restantes else [0])


@cache
def couts_naifs(tuiles, depart):
    """Coût du trajet le moins cher vers chaque case (Bellman-Ford, sans tables)."""
    couts = {depart: 0}
    for _ in range(len(CASES)):
        for case, cout in list(couts.items()):
            for _, vers, prix in pas_permis(tuiles, case, 6, ()):
                couts[vers] = min(couts.get(vers, 99), cout + prix)
    return {c: couts.get(c, 99) for c in range(len(CASES))}


def trajets_naifs(etat, tuiles, joueur):
    """Meilleur trajet vers chaque lieu, par énumération : (directions, cases)."""
    numeros, meilleurs = NUMERO[etat.carte], {}
    for cases, suite, cout in tous_les_trajets(tuiles, joueur.case, joueur.energie):
        if not numeros[cases[-1]]:
            continue
        neuves = sum(1 for c in cases if numeros[c] and not joueur.balises >> numeros[c] & 1)
        cle = (cout, -neuves, len(cases), suite)
        if cases[-1] not in meilleurs or cle < meilleurs[cases[-1]][0]:
            meilleurs[cases[-1]] = (cle, cases)
    return [(cle[3], cases) for cle, cases in meilleurs.values()]


def coups_naifs(etat):
    """Tous les coups étudiés, par énumération complète : (note, ordre, coup)."""
    joueur = etat.joueurs[etat.actif]
    resultat, vues = [], set()
    for place, tuile in enumerate(etat.offre):
        if tuile is None or tuile in vues:
            continue
        vues.add(tuile)
        for case in vue(etat)["poses"]:
            if DISTANCE[RANG[tuple(case)]][joueur.case] > 2:
                continue
            for sens in range(1 if tuile == "tourbillon" else 6):
                pose = {"place": place, "dir": sens, "case": case}
                rang = (place, RANG[tuple(case)], sens)
                conserver = {"pose": pose, "trajet": []}
                apres = appliquer(etat, conserver)[0]
                resultat.append((note_naive(etat, apres), (*rang, 0, ()), conserver))
                for suite, cases in trajets_naifs(etat, apres.tuiles, joueur):
                    engager = {"pose": pose, "trajet": [list(CASES[c]) for c in cases]}
                    note = note_naive(etat, appliquer(etat, engager)[0])
                    resultat.append((note, (*rang, 1, suite), engager))
    resultat.sort(key=lambda x: (-x[0], x[1]))
    return resultat


def riposte_naive(etat):
    """Meilleur gain du joueur actif s'il se déplaçait sans poser."""
    joueur, gain = etat.joueurs[etat.actif], 0
    avant = partie._score(joueur, etat.reglages)["total"]
    for _, cases in trajets_naifs(etat, etat.tuiles, joueur):
        pas = partie._suivre(joueur, etat.tuiles, cases)
        apres = partie._engager(etat, etat.actif, pas)[0][etat.actif]
        gain = max(gain, partie._score(apres, etat.reglages)["total"] - avant)
    return gain


def coup_naif(etat, coups):
    """Choix du niveau Normal parmi ces coups déjà rangés."""
    essais = []
    for note, ordre, joue in coups[:20]:
        apres = appliquer(etat, joue)[0]
        gain = 0 if apres.gagnants is not None else riposte_naive(apres)
        essais.append((2 * gain - note, ordre, joue))
    return min(essais)[2]


@pytest.mark.parametrize("beneficiaire", [PRESENTS, ARRIVANT])
@pytest.mark.parametrize("n", range(6))
def test_conforme_au_calcul_naif(n, beneficiaire):
    """Mêmes candidats, notes, ordre et choix final que l'énumération complète."""
    for etat in partie_au_hasard(n)[2][n % 4 : -1 : 4]:
        joueurs = tuple(replace(j, energie=min(j.energie, 4)) for j in etat.joueurs)
        reglages = replace(etat.reglages, beneficiaire=beneficiaire)
        etat = replace(etat, joueurs=joueurs, reglages=reglages)
        attendus = coups_naifs(etat)
        position = automate.Position(vue(etat), reglages)
        obtenus, etudes = automate.candidats(position, 10**6)
        assert etudes == len(attendus) == len(obtenus)
        assert [
            (c.note, automate.en_coup(position, c)) for c in obtenus
        ] == [(note, joue) for note, _, joue in attendus]
        for garder in (3, 20):
            courts = automate.candidats(position, garder)[0]
            assert [c.ordre() for c in courts] == [c.ordre() for c in obtenus[:garder]]
        assert automate.choisir(vue(etat), reglages) == coup_naif(etat, attendus)
        trajets = []
        for _, _, joue in attendus:
            if joue["trajet"] not in [t["trajet"] for t in trajets]:
                trajets.append(joue)
        for tirage in range(3):
            facile = automate.choisir(vue(etat), reglages, automate.FACILE, tirage)
            assert facile == trajets[:3][tirage % len(trajets[:3])]


@pytest.mark.parametrize("nombre", [2, 3, 4])
@pytest.mark.parametrize("niveau", automate.NIVEAUX)
def test_parties_entre_automates(nombre, niveau):
    for n in range(4):
        etat = nouvelle(graine(n), EQUIPAGES[:nombre])
        while etat.gagnants is None:
            lu = vue(etat)
            tirage = tirage_automate(etat)
            joue, etudes, ripostes = automate.analyser(lu, etat.reglages, niveau, tirage)
            assert automate.choisir(lu, etat.reglages, niveau, tirage) == joue
            assert 0 < etudes <= 1950 and ripostes <= 180
            etat, _ = appliquer(etat, joue)


def test_facile_varie_avec_le_tirage():
    etat = nouvelle(graine(4), EQUIPAGES[:2])
    lu, reglages = vue(etat), reglages_par_defaut(2)
    coups = [automate.choisir(lu, reglages, automate.FACILE, t) for t in range(3)]
    assert coups[0] != coups[1] != coups[2]


def test_niveau_inconnu_ou_partie_finie():
    etat = nouvelle(graine(4), EQUIPAGES[:2], Reglages(1))
    with pytest.raises(ValueError):
        automate.choisir(vue(etat), etat.reglages, "expert")
    while etat.gagnants is None:
        etat, _ = appliquer(etat, automate.choisir(vue(etat), etat.reglages))
    with pytest.raises(ValueError):
        automate.choisir(vue(etat), etat.reglages)


def test_conserver_ne_pose_pas_au_hasard():
    """À énergie nulle, la pose rapproche l'équipage de sa prochaine île."""
    etat = nouvelle(graine(4), EQUIPAGES[:2], Reglages(12, energies=(0, 0)), carte=1)
    joue = automate.choisir(vue(etat), etat.reglages)
    assert joue["trajet"] == []
    avant = couts_naifs(etat.tuiles, PORT)
    apres = couts_naifs(appliquer(etat, joue)[0].tuiles, PORT)
    assert min(apres[i] for i in ILES[1]) < min(avant[i] for i in ILES[1])
