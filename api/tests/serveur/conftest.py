import pytest
from outils_serveur import Serveur


@pytest.fixture
def lancer(tmp_path):
    """Lance un serveur ; il est arrêté à la fin de l'essai."""
    ouverts = []

    def lancer(limites=None, **essai):
        dossier = tmp_path / f"serveur{len(ouverts)}"
        dossier.mkdir()
        ouverts.append(Serveur(dossier, limites, **essai))
        return ouverts[-1]

    yield lancer
    for serveur in ouverts:
        serveur.arreter()


@pytest.fixture
def serveur(lancer):
    return lancer()
