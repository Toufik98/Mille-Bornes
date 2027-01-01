"""Aides des essais : un serveur en processus séparé et des joueurs qui gardent tout ce qu'ils reçoivent."""
import json
import multiprocessing
import secrets
import signal
import socket
import sqlite3
import time
from pathlib import Path

import httpx
from lancer import servir
from websockets.exceptions import ConnectionClosed
from websockets.sync.client import connect

from app.automate import choisir
from app.moteur import Reglages

# Les modules sont chargés une fois ; chaque serveur est ensuite un processus à part.
PROCESSUS = multiprocessing.get_context("forkserver")
PROCESSUS.set_forkserver_preload(["lancer"])
LARGE = {"salons_par_heure": 1000, "solos_par_heure": 1000, "connexions_par_adresse": 1000}


def port_libre():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class Serveur:
    def __init__(self, dossier, limites=None, **essai):
        self.dossier, self.port = Path(dossier), port_libre()
        self.limites, self.essai = LARGE | (limites or {}), essai
        self.trace = self.dossier / "trace.txt"
        self.demarrer()

    def demarrer(self, **essai):
        if essai:
            self.essai = essai
        self.processus = PROCESSUS.Process(
            target=servir, args=(self.dossier, self.port, self.limites, self.essai), daemon=True)
        self.processus.start()
        self.http = httpx.Client(base_url=f"http://127.0.0.1:{self.port}", timeout=20)
        for _ in range(400):
            if not self.processus.is_alive():
                raise AssertionError(self.trace.read_text())
            try:
                if self.http.get("/health").status_code == 200:
                    return
            except httpx.TransportError:
                time.sleep(0.05)
        raise AssertionError("le serveur ne répond pas")

    def tuer(self):
        """kill -9 : aucun nettoyage possible côté serveur."""
        self.processus.kill()
        self.processus.join()
        assert self.processus.exitcode == -signal.SIGKILL
        self.http.close()

    def arreter(self):
        if self.processus.is_alive():
            self.processus.terminate()
            self.processus.join(5)
            self.processus.kill()  # sans effet s'il s'est arrêté
            self.processus.join()
        self.http.close()

    def base(self):
        return sqlite3.connect(self.dossier / "rafalune.sqlite3", timeout=10, isolation_level=None)

    def lire(self, sql, *valeurs):
        base = self.base()
        try:
            return base.execute(sql, valeurs).fetchall()
        finally:
            base.close()

    def poster(self, chemin, corps, **entetes):
        return self.http.post(f"/api/v1{chemin}", json=corps, headers=entetes)

    def salon(self, nombre=2, lancer=True):
        """Salon de `nombre` joueurs : (code, jetons)."""
        jetons = [secrets.token_hex(16) for _ in range(nombre)]
        reponse = self.poster("/salons", {"mode": "salon", "jeton": jetons[0]})
        assert reponse.status_code == 201, reponse.text
        code = reponse.json()["code"]
        for jeton in jetons[1:]:
            assert self.poster(f"/salons/{code}/sieges", {"jeton": jeton}).status_code == 201
        if lancer:
            assert self.poster(f"/salons/{code}/lancement", {"jeton": jetons[0]}).status_code == 200
        return code, jetons


class Client:
    """Une page : elle ne connaît que ce que le serveur lui envoie."""

    def __init__(self, serveur, code, jeton, entrer=True, **options):
        self.ws = connect(
            f"ws://127.0.0.1:{serveur.port}/api/v1/salons/{code}/ws", compression=None, legacy=True, **options
        )
        self.recus, self.etat, self.salon = [], None, None
        if entrer:
            self.envoyer(type="entrer", jeton=jeton)
            self.attendre("salon")

    def envoyer(self, **message):
        self.ws.send(json.dumps({"v": 1} | message))

    def recevoir(self, delai=10):
        texte = self.ws.recv(timeout=delai)
        self.recus.append(texte)
        message = json.loads(texte)
        assert message["v"] == 1
        if message["type"] == "etat":
            self.etat = message
        if message["type"] == "salon":
            self.salon = message
        return message

    def attendre(self, *types, si=lambda m: True, delai=10):
        fin = time.monotonic() + delai
        while True:
            message = self.recevoir(max(0.01, fin - time.monotonic()))
            if message["type"] in types and si(message):
                return message

    def attendre_seq(self, seq, delai=10):
        while self.etat is None or self.etat["seq"] < seq:
            self.attendre("etat", delai=delai)
        return self.etat

    def rien(self, delai=0.3):
        """Vrai si rien n'arrive pendant ce délai."""
        try:
            self.recevoir(delai)
        except TimeoutError:
            return True
        return False

    def fermeture(self, delai=10):
        """Lit jusqu'à la fermeture et rend son code."""
        try:
            while True:
                self.recevoir(delai)
        except ConnectionClosed as fin:
            return fin.rcvd.code if fin.rcvd else None

    @property
    def a_moi(self):
        return self.etat["vue"]["actif"] == self.etat["siege"]

    def choisir(self):
        regles = {c: v for c, v in self.etat["regles"].items() if c != "version"}
        return choisir(self.etat["vue"], Reglages(**regles))

    def jouer(self, coup=None, coup_id=None, seq=None):
        message = {
            "type": "coup", "coup_id": coup_id or secrets.token_hex(8),
            "seq": self.etat["seq"] if seq is None else seq, "coup": coup or self.choisir(),
        }
        self.envoyer(**message)
        return message

    def fermer(self):
        self.ws.close()


def entrer(serveur, code, jetons):
    """Tous les joueurs entrent ; rend les clients, dans l'ordre de jeu, au même état."""
    clients = [Client(serveur, code, jeton) for jeton in jetons]
    for client in clients:
        client.attendre("etat", si=lambda m: all(m["presents"]))
    return sorted(clients, key=lambda c: c.etat["siege"])


def tour(clients):
    """Le joueur actif joue ; tous reçoivent l'état suivant."""
    seq = clients[0].etat["seq"]
    message = next(c for c in clients if c.a_moi).jouer()
    for client in clients:
        client.attendre_seq(seq + 1)
    return message


def attendre_fichier(chemin, delai=15):
    fin = time.monotonic() + delai
    while not chemin.exists():
        assert time.monotonic() < fin, f"{chemin.name} n'apparaît pas"
        time.sleep(0.01)
