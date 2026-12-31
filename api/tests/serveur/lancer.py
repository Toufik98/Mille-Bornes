"""Lance le vrai serveur uvicorn pour les essais, avec les options de production.

Seuls changent l'adresse d'écoute, le dossier de données, les nombres de limites.py
et, si l'essai le demande, un arrêt au milieu d'une écriture ou un automate lent.
"""
import os
import time
from pathlib import Path

import uvicorn

from app import journal, salons
from app.limites import Limites
from app.main import OPTIONS, creer


def bloquer(dossier, moment):
    """Attend sans fin à un endroit précis de l'écriture d'un coup : l'essai tue alors le serveur."""
    ordinaire = journal.Journal._valider

    def valider(self):
        if not (dossier / "bloquer").exists():
            return ordinaire(self)
        if moment == "apres":
            ordinaire(self)
        (dossier / "bloque").touch()
        time.sleep(600)

    journal.Journal._valider = valider


def trainer(dossier, secondes):
    """Validation lente quand le fichier « lent » existe, comme sur un disque chargé."""
    ordinaire = journal.Journal._valider

    def valider(self):
        if (dossier / "lent").exists():
            time.sleep(secondes)
        ordinaire(self)

    journal.Journal._valider = valider


def ralentir(dossier, secondes):
    choisir = salons.choisir

    def lent(*arguments):
        (dossier / "calcul").touch()
        time.sleep(secondes)
        return choisir(*arguments)

    salons.choisir = lent


def servir(dossier, port, limites, essai):
    """Corps du processus serveur ; tout ce qu'il écrit va dans trace.txt."""
    trace = os.open(dossier / "trace.txt", os.O_WRONLY | os.O_CREAT | os.O_APPEND)
    os.dup2(trace, 1)
    os.dup2(trace, 2)
    if "bloquer" in essai:
        bloquer(Path(dossier), essai["bloquer"])
    if "ecriture_lente" in essai:
        trainer(Path(dossier), essai["ecriture_lente"])
    if "automate_lent" in essai:
        ralentir(Path(dossier), essai["automate_lent"])
    uvicorn.run(creer(dossier, Limites(**limites)), **(OPTIONS | {"host": "127.0.0.1", "port": port}))
