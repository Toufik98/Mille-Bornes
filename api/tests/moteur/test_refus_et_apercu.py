"""Refus sans effet, aperçus successifs, secret de la graine et du sac."""

import copy
import json
from dataclasses import replace
from random import Random

import pytest
from outils_moteur import (
    EQUIPAGES,
    coup,
    graine,
    partie_au_hasard,
    partie_carte_1,
    sac_commencant_par,
    tous_les_trajets,
)

from app.automate import FACILE, NORMAL, choisir
from app.moteur import (
    CoupRefuse,
    Reglages,
    apercu,
    appliquer,
    confier,
    empreinte,
    nouvelle,
    tirage_automate,
    vue,
)
from app.moteur.plateau import CASES, NB_CASES, RANG, coder


def etat_d_essai():
    """Carte 1 ; A en (2, 0) avec 2 énergies, Brise vers E en (1, 0), à A de jouer."""
    etat = partie_carte_1("brise", "fourche", "tourbillon", "brise", "brise")
    etat, _ = appliquer(etat, coup(0, 0, (1, 0), (1, 0), (2, 0)))
    etat, _ = appliquer(etat, coup(0, 0, (-1, 0)))
    return etat


REFUS = [
    ("tuile_absente", coup(3, 0, (0, 1))),
    ("tuile_absente", coup(-1, 0, (0, 1))),
    ("dir_invalide", coup(2, 1, (0, 1))),
    ("dir_invalide", coup(0, 6, (0, 1))),
    ("case_interdite", coup(0, 0, (3, 0))),    # île
    ("case_interdite", coup(0, 0, (0, 0))),    # Port
    ("case_interdite", coup(0, 0, (2, 0))),    # son propre équipage
    ("case_interdite", coup(0, 0, (-1, 0))),   # pose du tour précédent
    ("case_interdite", coup(0, 0, (4, 0))),    # hors du plateau
    ("non_voisine", coup(0, 0, (0, 1), (1, 2))),
    ("non_voisine", coup(0, 0, (0, 1), (2, 0))),
    ("non_voisine", coup(0, 0, (0, 1), (3, 0), (4, 0))),
    ("deja_passee", coup(0, 0, (0, 1), (2, 1), (2, 0))),
    ("sens_interdit", coup(0, 0, (0, 1), (1, 0), (0, 0))),
    ("energie", coup(0, 0, (0, 1), (2, 1), (1, 2), (0, 2))),
    ("mal_forme", None),
    ("mal_forme", {"pose": {"place": 0, "dir": 0, "case": [0, 1]}}),
    ("mal_forme", {**coup(0, 0, (0, 1)), "energie": 6}),
    ("mal_forme", coup(True, 0, (0, 1))),
    ("mal_forme", coup(0, 0.0, (0, 1))),
    ("mal_forme", coup(0, 0, (0, 1, 2))),
    ("mal_forme", coup(0, 0, (0, 1), ("1", 0))),
    ("mal_forme", {**coup(0, 0, (0, 1)), "trajet": "(1, 0)"}),
    ("mal_forme", coup(0, 0, (0, 1), *[(1, 0)] * 38)),
]


@pytest.mark.parametrize(("motif", "joue"), REFUS)
def test_refus_sans_effet(motif, joue):
    etat = etat_d_essai()
    avant, temoin = empreinte(etat), copy.deepcopy(etat)
    for fonction in (appliquer, apercu):
        with pytest.raises(CoupRefuse) as refus:
            fonction(etat, joue)
        assert refus.value.motif == motif
    assert etat == temoin and empreinte(etat) == avant


def test_refus_apres_la_fin():
    etat = partie_au_hasard(3)[2][-1]
    for fonction in (appliquer, apercu):
        with pytest.raises(CoupRefuse) as refus:
            fonction(etat, coup(0, 0, (0, 1)))
        assert refus.value.motif == "fini"


def test_refus_sur_un_emplacement_vide():
    etat = replace(etat_d_essai(), offre=("brise", None, "brise"))
    with pytest.raises(CoupRefuse) as refus:
        appliquer(etat, coup(1, 0, (0, 1)))
    assert refus.value.motif == "tuile_absente"


def test_appliquer_ne_modifie_rien():
    _, journal, etats = partie_au_hasard(11)
    for etat, joue in zip(etats, journal):
        temoin, copie = copy.deepcopy(etat), copy.deepcopy(joue)
        appliquer(etat, joue)
        apercu(etat, joue)
        assert etat == temoin and joue == copie


def test_pas_d_interdiction_au_premier_tour():
    etat = partie_carte_1()
    for q, r in CASES:
        if [q, r] in vue(etat)["poses"]:
            appliquer(etat, coup(0, 0, (q, r)))


def test_apercu_du_contrat():
    etat = partie_carte_1()
    rendu = apercu(etat, coup(0, 0, (1, 0), (1, 0)))
    assert rendu["cout"] == 1 and rendu["reste"] == 2
    assert rendu["score"] == {"balises": 0, "liaisons": 0, "total": 0}
    assert {"case": [2, 0], "cout": 0} in rendu["voisines"]
    assert {"case": [3, 0], "cout": 1, "par": [[2, 0], [3, 0]]} in rendu["atteignables"]


@pytest.mark.parametrize("n", range(12))
def test_tout_trajet_se_construit_par_apercus(n):
    """Les aperçus donnent exactement les pas permis, après chaque début de trajet."""
    hasard = Random(n)
    etats = partie_au_hasard(n)[2][:-1]
    etat = max(etats[4:], key=lambda e: (e.joueurs[e.actif].energie <= 4, e.joues))
    place = hasard.choice([p for p, t in enumerate(etat.offre) if t])
    sens = 0 if etat.offre[place] == "tourbillon" else hasard.randrange(6)
    case = hasard.choice(vue(etat)["poses"])
    tuiles = appliquer(etat, coup(place, sens, case))[0].tuiles
    joueur = etat.joueurs[etat.actif]

    suites, meilleurs = {(): set()}, {}
    for cases, _, cout in tous_les_trajets(tuiles, joueur.case, joueur.energie):
        suites.setdefault(cases[:-1], set()).add(cases[-1])
        suites.setdefault(cases, set())
        meilleurs[cases[-1]] = min(cout, meilleurs.get(cases[-1], cout))
    depart = apercu(etat, coup(place, sens, case))
    assert {RANG[tuple(a["case"])]: a["cout"] for a in depart["atteignables"]} == meilleurs
    debuts = sorted(suites)
    for debut in hasard.sample(debuts, min(300, len(debuts))):
        prepare = coup(place, sens, case, *(CASES[c] for c in debut))
        rendu = apercu(etat, prepare)
        assert {RANG[tuple(v["case"])] for v in rendu["voisines"]} == suites[debut]
        for accessible in rendu["atteignables"]:
            entier = {**prepare, "trajet": prepare["trajet"] + accessible["par"]}
            joue = appliquer(etat, entier)[0].joueurs[etat.actif]
            assert rendu["reste"] - joue.energie == accessible["cout"]


def test_apercu_ne_montre_pas_la_prochaine_tuile():
    debut = ("brise", "fourche", "brise")
    joue = coup(1, 2, (1, 0), (1, 0))
    rendus = [
        apercu(partie_carte_1(*debut, suivante), joue)
        for suivante in ("brise", "fourche", "tourbillon")
    ]
    assert rendus[0] == rendus[1] == rendus[2]


@pytest.mark.parametrize("n", range(20))
def test_sac_cache_sans_influence(n):
    """Permuter le sac ne change ni la vue, ni le coup de l'automate."""
    etats = partie_au_hasard(n)[2]
    for etat in etats[:-1:5]:
        melange = list(etat.sac)
        Random(n).shuffle(melange)
        autre = replace(etat, sac=tuple(melange))
        assert vue(autre) == vue(etat)
        for niveau in (FACILE, NORMAL):
            tirage = tirage_automate(etat)
            assert tirage_automate(autre) == tirage
            assert choisir(vue(autre), autre.reglages, niveau, tirage) == choisir(
                vue(etat), etat.reglages, niveau, tirage
            )


def test_graine_secrete_jusqu_a_la_fin():
    for n in range(30):
        secret = f"secret{n:026x}"
        etat = nouvelle(secret, EQUIPAGES[: 2 + n % 3])
        hasard = partie_au_hasard(n)[1]
        for joue in hasard:
            assert secret not in json.dumps(vue(etat)) and vue(etat)["fin"] is None
            assert empreinte(etat) not in json.dumps(vue(etat))
            try:
                etat, evenements = appliquer(etat, joue)
            except CoupRefuse:  # journal d'une autre graine : certains coups tombent
                continue
            if etat.gagnants is None:
                assert secret not in json.dumps(evenements)
    fin = partie_au_hasard(0)[2][-1]
    assert vue(fin)["fin"]["graine"] == fin.graine


def test_vue_en_json():
    for etat in partie_au_hasard(5)[2]:
        rendu = vue(etat)
        assert json.loads(json.dumps(rendu)) == rendu
        assert len(rendu["poses"]) <= 28


def test_imposer_un_tirage_ne_change_pas_les_autres():
    libre = nouvelle(graine(9), EQUIPAGES[:4])
    assert nouvelle(graine(9), EQUIPAGES[:4], carte=2).ordre == libre.ordre
    assert nouvelle(graine(9), EQUIPAGES[:4], carte=2).sac == libre.sac
    impose = nouvelle(graine(9), EQUIPAGES[:4], sac=sac_commencant_par("fourche"))
    assert (impose.carte, impose.ordre) == (libre.carte, libre.ordre)


def test_confier_un_siege():
    etat = partie_carte_1()
    confie = confier(etat, 1, True)
    assert [j["automate"] for j in vue(confie)["joueurs"]] == [False, True]
    assert empreinte(confie) == empreinte(etat)


def test_energie_nulle_sur_une_tuile():
    """Sans énergie, on peut encore suivre le vent."""
    etat = partie_carte_1(reglages=Reglages(12, energies=(1, 3)))
    etat, _ = appliquer(etat, coup(0, 0, (1, 0), (1, 0)))
    etat, _ = appliquer(etat, coup(0, 0, (-1, 0)))
    assert etat.joueurs[0].energie == 0
    etat, _ = appliquer(etat, coup(0, 0, (0, 1), (2, 0)))
    assert etat.joueurs[0].case == RANG[2, 0]
    assert etat.tuiles == tuple(
        coder("brise", 0) if CASES[c] in ((1, 0), (-1, 0), (0, 1)) else 0
        for c in range(NB_CASES)
    )
