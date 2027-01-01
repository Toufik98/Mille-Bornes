"""Règles : exemple de référence, coûts, balises, liaisons, fin de partie."""

from dataclasses import replace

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

from app.moteur import (
    ARRIVANT,
    Reglages,
    appliquer,
    coup_par_defaut,
    empreinte,
    nouvelle,
    poses,
    vue,
)
from app.moteur.chemins import compter_trajets
from app.moteur.plateau import (
    CASES,
    COMPOSITION,
    COUT,
    DISTANCE,
    ILES,
    NB_CASES,
    PORT,
    RANG,
    coder,
)

COUPS_EXEMPLE = (
    coup(0, 0, (1, 0), (1, 0), (2, 0), (3, 0)),
    coup(0, 5, (1, -1), (1, -1), (2, -2)),
    coup(0, 2, (2, 1), (2, 1), (1, 2)),
    coup(0, 1, (2, -1), (2, -1), (2, 0), (3, 0)),
)


def test_exemple_de_reference():
    etat = partie_carte_1()
    attendus = [((7, 0), (1, 3)), ((7, 7), (1, 2)), ((12, 7), (0, 2)), ((13, 12), (0, 0))]
    for joue, (scores, energies) in zip(COUPS_EXEMPLE, attendus):
        etat, _ = appliquer(etat, joue)
        joueurs = vue(etat)["joueurs"]
        assert tuple(j["score"]["total"] for j in joueurs) == scores
        assert tuple(j["energie"] for j in joueurs) == energies


def test_evenements_de_l_exemple():
    etat = partie_carte_1()
    for joue in COUPS_EXEMPLE[:3]:
        etat, _ = appliquer(etat, joue)
    _, evenements = appliquer(etat, COUPS_EXEMPLE[3])
    assert evenements == [
        {"type": "tuile_posee", "case": [2, -1], "tuile": "brise", "dir": 1, "remplacee": None},
        {"type": "pas", "siege": 1, "de": [2, -2], "vers": [2, -1], "cout": 1, "energie": 1},
        {"type": "pas", "siege": 1, "de": [2, -1], "vers": [2, 0], "cout": 0, "energie": 1},
        {"type": "pas", "siege": 1, "de": [2, 0], "vers": [3, 0], "cout": 1, "energie": 0},
        {"type": "balise", "siege": 1, "case": [3, 0], "points": 3},
        {"type": "balise", "siege": 0, "case": [3, 0], "points": 1},
        {"type": "liaison", "siege": 1, "a": [2, -2], "b": [3, 0]},
        {"type": "score", "siege": 0, "score": {"balises": 7, "liaisons": 6, "total": 13}},
        {"type": "score", "siege": 1, "score": {"balises": 6, "liaisons": 6, "total": 12}},
        {"type": "offre", "place": 0, "tuile": "brise"},
        {"type": "tour", "numero": 5, "siege": 0},
    ]


def test_plus_un_a_l_arrivant():
    etat = partie_carte_1(reglages=Reglages(12, beneficiaire=ARRIVANT))
    for joue in COUPS_EXEMPLE:
        etat, _ = appliquer(etat, joue)
    assert [j["score"]["total"] for j in vue(etat)["joueurs"]] == [12, 13]


def test_plateau_et_cartes():
    assert NB_CASES == 37 and sum(COMPOSITION.values()) == 26
    for iles in ILES.values():
        lieux = (PORT, *iles)
        assert len(set(lieux)) == 9
        assert all(DISTANCE[a][b] > 1 for a in lieux for b in lieux if a != b)
        assert {(-q, -r) for q, r in (CASES[i] for i in iles)} == {CASES[i] for i in iles}


# Coût attendu selon l'écart (sens horaire) entre la sortie et d.
COUTS_ATTENDUS = {
    "brise": (0, 1, 2, None, 2, 1),
    "fourche": (0, 0, 1, 2, 2, 1),
    "tourbillon": (0,) * 6,
}


@pytest.mark.parametrize("tuile", COUTS_ATTENDUS)
@pytest.mark.parametrize("sens", range(6))
def test_couts_du_vent(tuile, sens):
    if tuile == "tourbillon" and sens:
        assert coder(tuile, sens) is None
        return
    for ecart, attendu in enumerate(COUTS_ATTENDUS[tuile]):
        cout = COUT[coder(tuile, sens)][(sens + ecart) % 6]
        assert cout == (3 if attendu is None else attendu)


@pytest.mark.parametrize(
    ("energie", "attendu"), [(3, 174), (4, 702), (5, 2382), (6, 7254)]
)
def test_nombre_de_trajets_depuis_le_port(energie, attendu):
    vide = (0,) * NB_CASES
    assert compter_trajets(vide, PORT, energie) == attendu
    assert sum(1 for _ in tous_les_trajets(vide, PORT, energie)) == attendu


def test_conserver_plafonne_l_energie():
    etat = partie_carte_1(reglages=Reglages(12, energies=(5, 3)))
    etat, evenements = appliquer(etat, coup(0, 0, (1, 0)))
    assert etat.joueurs[0].energie == 6
    assert evenements[1] == {"type": "conserve", "siege": 0, "gain": 1, "energie": 6}


def test_remplacement_et_offre():
    etat = partie_carte_1("brise", "fourche", "tourbillon", "fourche", "brise")
    etat, _ = appliquer(etat, coup(1, 4, (1, 0)))
    assert etat.offre == ("brise", "fourche", "tourbillon")
    etat, _ = appliquer(etat, coup(0, 0, (0, 1)))
    assert etat.offre == ("brise", "fourche", "tourbillon")
    etat, evenements = appliquer(etat, coup(2, 0, (1, 0)))
    assert evenements[0]["remplacee"] == {"tuile": "fourche", "dir": 4}
    assert etat.tuiles[RANG[1, 0]] == coder("tourbillon", 0)
    assert sum(1 for t in etat.tuiles if t) == 2


def test_s_arreter_dans_le_ciel_coupe_la_chaine():
    etat = partie_carte_1()
    etat, _ = appliquer(etat, coup(0, 0, (1, 0), (1, 0), (2, 0)))
    etat, _ = appliquer(etat, coup(0, 0, (-1, 0)))
    etat, _ = appliquer(etat, coup(0, 0, (0, 1), (3, 0)))
    assert vue(etat)["joueurs"][0]["score"] == {"balises": 3, "liaisons": 0, "total": 3}


def test_balise_a_trois_joueurs():
    """Chacun de ceux qui étaient là gagne 1, pas l'arrivant."""
    etat = nouvelle(graine(2), EQUIPAGES[:3], carte=1, ordre=(0, 1, 2),
                    sac=sac_commencant_par(*("brise",) * 8))
    trajet = ((1, 0), (2, 0), (3, 0))
    for case in ((-1, 0), (0, -1), (-1, 1)):
        etat, evenements = appliquer(etat, coup(0, 0, case, *trajet))
    assert [(e["siege"], e["points"]) for e in evenements if e["type"] == "balise"] == [
        (2, 3), (0, 1), (1, 1),
    ]
    assert [j.points for j in etat.joueurs] == [5, 4, 3]


def test_fin_apres_le_dernier_tour():
    for n in range(6):
        depart, journal, etats = partie_au_hasard(n)
        assert len(journal) == {2: 16, 3: 24, 4: 24}[len(depart.joueurs)]
        assert all(e.gagnants is None for e in etats[:-1])
        derniere = vue(etats[-1])
        assert derniere["actif"] is None and derniere["poses"] == []
        assert derniere["fin"]["graine"] == depart.graine
        visibles = sum(t is not None for t in derniere["offre"])
        assert sum(derniere["sac"].values()) + visibles == 26 - len(journal)
        assert visibles == (3 if len(depart.joueurs) == 2 else 2)


def _finir(*joueurs):
    """Dernier tour d'une partie où ces valeurs sont imposées aux deux joueurs."""
    etat = partie_carte_1(reglages=Reglages(1))
    etat, _ = appliquer(etat, coup(0, 0, (1, 0)))
    etat = replace(etat, joueurs=tuple(
        replace(j, **valeurs) for j, valeurs in zip(etat.joueurs, joueurs)
    ))
    return appliquer(etat, coup(0, 0, (0, 1)))[0].gagnants


def test_egalites():
    un, deux = 0b110, 0b1110  # Port et une île, Port et deux îles
    # Le second joueur conserve : il finit avec 2 énergies de plus.
    assert _finir({"points": 7}, {"points": 6}) == (0,)
    assert _finir({"points": 6, "balises": un}, {"points": 6, "balises": deux}) == (1,)
    assert _finir({"points": 6, "balises": deux}, {"points": 6, "balises": un}) == (0,)
    assert _finir({"points": 6, "energie": 4}, {"points": 6, "energie": 1}) == (0,)
    assert _finir({"points": 6, "energie": 3}, {"points": 6, "energie": 1}) == (0, 1)


def test_coup_par_defaut():
    etat = partie_carte_1("fourche", "brise", "brise")
    joue = coup_par_defaut(etat)
    # Cases à 3 du Port, hors îles de la carte 1 : la plus petite est (-3, 1).
    assert joue == coup(0, 0, (-3, 1))
    apres, _ = appliquer(etat, joue)
    assert apres.joueurs[0].energie == 5
    assert coup_par_defaut(apres)["pose"]["case"] != [-3, 1]


def test_partie_entiere_par_defaut():
    for nombre in (2, 3, 4):
        etat = nouvelle(graine(nombre), EQUIPAGES[:nombre])
        while etat.gagnants is None:
            joue = coup_par_defaut(etat)
            assert not etat.tuiles[RANG[tuple(joue["pose"]["case"])]]
            etat, _ = appliquer(etat, joue)
        assert len(etat.gagnants) == nombre  # personne n'a bougé


def test_mille_parties_rejouees():
    for n in range(1000):
        depart, journal, etats = partie_au_hasard(n)
        rejoue = nouvelle(depart.graine, EQUIPAGES[: 2 + n % 3])
        for joue in journal:
            rejoue, _ = appliquer(rejoue, joue)
        assert empreinte(rejoue) == empreinte(etats[-1])


def test_empreinte_stable():
    """Valeur figée : un changement de règle ou de format doit être volontaire."""
    etat = partie_carte_1(reglages=Reglages(12))
    for joue in COUPS_EXEMPLE:
        etat, _ = appliquer(etat, joue)
    assert empreinte(etat) == EMPREINTE_EXEMPLE
    assert empreinte(appliquer(etat, coup(0, 0, (0, 1)))[0]) != EMPREINTE_EXEMPLE


EMPREINTE_EXEMPLE = "70346e8340af00a29a4ace85fbb1313a552dbc7e02f7a23f90f5e31cb39d8fa7"


def test_poses_de_la_vue():
    etat = partie_carte_1()
    assert len(poses(etat)) == 28
    etat, _ = appliquer(etat, coup(0, 0, (1, 0), (0, 1)))
    permises = poses(etat)
    assert [1, 0] not in permises and [0, 1] not in permises
    assert len(permises) == 26 and permises == sorted(permises)


def test_reglages_refuses():
    for valeurs in (
        {"tours_par_joueur": 0}, {"tours_par_joueur": 14}, {"tours_par_joueur": 12.0},
        {"tours_par_joueur": 12, "energies": (7, 3)}, {"tours_par_joueur": 12, "energies": (3,)},
        {"tours_par_joueur": 12, "beneficiaire": "personne"},
    ):
        with pytest.raises(ValueError):
            nouvelle(graine(1), EQUIPAGES[:2], Reglages(**valeurs))
    for equipages in (EQUIPAGES[:1], ("Bora", "Bora"), (*EQUIPAGES, "Sirocco")):
        with pytest.raises(ValueError):
            nouvelle(graine(1), equipages)
    for options in ({"carte": 4}, {"ordre": (0, 0)}, {"sac": ["brise"] * 26}):
        with pytest.raises(ValueError):
            nouvelle(graine(1), EQUIPAGES[:2], **options)
