"""Outil de simulation : parties rejouables, rôles aux bonnes places."""

import importlib
import json
import sys
from pathlib import Path

import pytest

OUTIL = Path(__file__).resolve().parents[2] / "outils" / "simuler.py"
if not OUTIL.exists():  # l'image Docker ne contient que app/ et tests/
    pytest.skip("outils/ absent", allow_module_level=True)
sys.path.insert(0, str(OUTIL.parent))  # importable aussi par les processus de calcul
simuler = importlib.import_module("simuler")


@pytest.mark.parametrize("nom", [*simuler.STRATEGIES, "facile", "facile_varie"])
def test_partie_rejouable(nom):
    """Chaque stratégie finit ses parties par des coups permis, toujours les mêmes."""
    for numero in range(3):
        partie = simuler.jouer(numero, "t8+p2", (nom, "normal"), 0)
        assert partie == simuler.jouer(numero, "t8+p2", (nom, "normal"), 0)
        assert partie["r"] == numero % 2 and partie["g"]


def test_roles_et_places(monkeypatch):
    """À chaque place joue bien le rôle que le bilan lui attribue."""
    vus = []
    decider = simuler.decider
    monkeypatch.setattr(
        simuler, "decider", lambda etat, nom: vus.append((etat.actif, nom)) or decider(etat, nom)
    )
    roles = ("pionnier", "fonceur", "econome")
    for numero in range(3):
        vus.clear()
        partie = simuler.jouer(numero, "actuel", roles, 0)
        for rang, role in enumerate(roles):
            assert ((rang - partie["r"]) % 3, role) in vus
        assert len(set(vus)) == 3


def test_reprise(tmp_path, capsys):
    """Relancer complète le fichier et donne les mêmes lignes qu'un seul lancement."""
    def lancer(dossier, parties):
        options = simuler.argparse.Namespace(
            dossier=tmp_path / dossier, reglages="t9+e43", cas="places2", parties=parties,
            premier=5, duree=60, processus=1,
        )
        assert simuler.commande_jouer(options) == 0
        return (tmp_path / dossier / "t9+e43.normal-normal.jsonl").read_text()

    lancer("deux", 2)
    assert lancer("deux", 4) == lancer("un", 4)
    capsys.readouterr()
    simuler.commande_bilan(simuler.argparse.Namespace(dossier=tmp_path / "un"))
    bilan = json.loads(capsys.readouterr().out)
    assert bilan["parties"] == 4 and bilan["graines"] == "5-8"


@pytest.mark.parametrize("nombre", [2, 3, 4])
def test_temoin_sans_secret(nombre):
    """Le témoin joue des coups permis et ignore l'ordre réel du sac."""
    etat = simuler.nouvelle(simuler.graine(7), simuler.EQUIPAGES[:nombre])
    for _ in range(3):
        coup = simuler.temoin(etat)
        autre = simuler.replace(etat, sac=etat.sac[::-1])
        assert simuler.temoin(autre) == coup
        etat, _ = simuler.appliquer(etat, coup)


def test_marge_d_erreur():
    assert simuler.moyenne([0, 1] * 200) == pytest.approx((50, 4.906), abs=0.01)
