"""Parties entières, coupures et répétitions, sur un vrai serveur uvicorn."""
import json
import shutil
import sqlite3
import threading

import pytest
from outils_serveur import Client, attendre_fichier, entrer, tour

from app.moteur import Reglages, appliquer, empreinte, nouvelle
from app.moteur.partie import VERSION as REGLES


def secrets_de(serveur, code):
    """Graine, puis empreinte et ordre du sac à chaque tour, relus dans la base."""
    (id_, graine, regles, equipages), = serveur.lire(
        "SELECT s.id, graine, reglages, (SELECT json_group_array(equipage) FROM "
        "(SELECT equipage FROM sieges WHERE salon = s.id ORDER BY rang)) FROM salons s WHERE code = ?", code)
    etat = nouvelle(graine, json.loads(equipages), Reglages(**json.loads(regles)))
    cherches = [graine]
    for (coup,) in serveur.lire("SELECT coup FROM coups WHERE salon = ? ORDER BY seq", id_):
        cherches.append(empreinte(etat))
        if len(etat.sac) > 3:  # à trois tuiles, l'ordre peut être le même que celui de l'offre, publique
            cherches += [json.dumps(etat.sac), json.dumps(etat.sac, separators=(",", ":"))]
        etat, _ = appliquer(etat, json.loads(coup))
    return etat, cherches


def test_partie_entiere_a_deux(serveur):
    code, jetons = serveur.salon()
    clients = entrer(serveur, code, jetons)
    while clients[0].etat["vue"]["fin"] is None:
        tour(clients)
    a, b = clients
    assert a.etat["seq"] == b.etat["seq"] == 16
    assert a.etat["vue"] == b.etat["vue"]
    assert a.etat["echeance"] is None
    etat, cherches = secrets_de(serveur, code)

    # Ni graine, ni empreinte, ni ordre du sac dans les octets reçus avant la fin.
    for client in clients:
        *avant, dernier = client.recus
        assert len(avant) > 15
        assert not [s for s in cherches for texte in avant if s in texte]
        assert cherches[0] in dernier  # la recherche sait trouver la graine
        for message in map(json.loads, avant):
            assert message.get("relecture") is None
            if message["type"] == "etat":
                assert set(message["vue"]) == {
                    "numero", "actif", "carte", "iles", "tuiles", "offre", "sac", "poses", "joueurs", "fin"}
                assert set(message["vue"]["sac"]) == {"brise", "fourche", "tourbillon"}  # des nombres, sans ordre
                assert message["vue"]["fin"] is None

    relecture = serveur.http.get(f"/api/v1/relectures/{a.etat['relecture']}")
    assert relecture.status_code == 200
    rejouee = relecture.json()
    assert rejouee["empreinte"] == empreinte(etat)
    assert serveur.lire("SELECT empreinte FROM salons") == [(empreinte(etat),)]
    assert len(rejouee["etapes"]) == 16
    assert rejouee["etapes"][-1]["vue"] == a.etat["vue"]
    assert not [j for j in [code, *jetons] if j in relecture.text]
    a.jouer({"pose": {"place": 0, "dir": 0, "case": [1, 0]}, "trajet": []})
    assert a.attendre("refus")["code"] == "fini"


@pytest.mark.parametrize("nombre", [3, 4])
def test_partie_a_trois_et_quatre(serveur, nombre):
    clients = entrer(serveur, *serveur.salon(nombre))
    while clients[0].etat["vue"]["fin"] is None:
        tour(clients)
    assert all(c.etat["vue"] == clients[0].etat["vue"] for c in clients)


def test_forme_des_messages(serveur):
    clients = entrer(serveur, *serveur.salon())
    a = clients[0]
    assert set(a.salon) == {"v", "type", "code", "mode", "niveau", "rang", "createur", "lance", "places"}
    champs = {"v", "type", "seq", "siege", "regles", "origine", "evenements", "vue", "presents",
              "echeance", "relecture"}
    assert set(a.etat) == champs
    assert (a.etat["seq"], a.etat["origine"], a.etat["evenements"]) == (0, None, [])
    assert a.etat["presents"] == [True, True]
    assert 55_000 < a.etat["echeance"] <= 60_000
    assert a.etat["regles"]["version"] == REGLES
    tour(clients)
    assert a.etat["origine"] == "joueur"
    assert a.etat["evenements"][0]["type"] == "tuile_posee"


def test_apercu(serveur):
    a, b = entrer(serveur, *serveur.salon())
    pose = {"place": 0, "dir": 0, "case": a.etat["vue"]["poses"][0]}
    a.envoyer(type="apercu", ref=7, seq=0, pose=pose, trajet=[])
    reponse = a.attendre("apercu")
    assert set(reponse) == {"v", "type", "ref", "seq", "cout", "reste", "score", "voisines", "atteignables"}
    assert (reponse["ref"], reponse["seq"], reponse["reste"]) == (7, 0, 3)
    a.envoyer(type="apercu", ref=8, seq=0, pose=pose | {"case": [0, 0]}, trajet=[])
    refus = a.attendre("refus")
    assert (refus["ref"], refus["code"], refus["motif"]) == (8, "illegal", "case_interdite")
    a.envoyer(type="apercu", ref=8, seq=0, pose=pose, trajet=[])  # ref dépassée : ignorée
    a.envoyer(type="apercu", ref=9, seq=5, pose=pose, trajet=[])
    assert a.attendre("refus", "apercu")["code"] == "perime"
    b.envoyer(type="apercu", ref=1, seq=0, pose=pose, trajet=[])
    assert b.attendre("refus")["code"] == "hors_tour"
    assert serveur.lire("SELECT count(*) FROM coups") == [(0,)]


@pytest.mark.parametrize("message", [
    "", "{", "[]", "3", '{"v":1}', '{"v":2,"type":"reprendre"}', '{"v":1,"type":"inconnu"}',
    '{"v":1,"type":"coup"}', '{"v":1,"type":"coup","coup_id":3,"seq":0,"coup":{}}',
    '{"v":1,"type":"coup","coup_id":"x","seq":true,"coup":{}}',
    '{"v":1,"type":"coup","coup_id":"x","seq":0,"coup":{"pose":{},"trajet":NaN}}',
    '{"v":1,"type":"apercu","ref":"a","seq":0,"pose":{},"trajet":[]}',
    '{"v":1,"type":"entrer","jeton":"' + "0" * 32 + '"}', "[" * 4000, b"\x00\xff",
])
def test_message_mal_forme(serveur, message):
    clients = entrer(serveur, *serveur.salon())
    clients[0].ws.send(message)
    refus = clients[0].attendre("refus")
    assert (refus["code"], refus["motif"]) == ("illegal", "mal_forme")
    tour(clients)  # la connexion et la partie continuent
    assert "Traceback" not in serveur.trace.read_text()


def test_coupure_et_retour(serveur):
    code, jetons = serveur.salon()
    clients = entrer(serveur, code, jetons)
    tour(clients)
    a, b = clients
    a.ws.socket.close()  # coupure sans fermeture propre
    b.attendre("etat", si=lambda m: m["presents"] == [False, True])
    seq = b.etat["seq"]
    b.jouer()
    b.attendre_seq(seq + 1)
    retour = next(c for c in (Client(serveur, code, j) for j in jetons) if c.attendre("etat")["siege"] == 0)
    assert retour.etat["seq"] == seq + 1
    assert retour.etat["vue"] == b.etat["vue"]
    retour.jouer()
    assert retour.attendre_seq(seq + 2)["origine"] == "joueur"


def test_deuxieme_page_remplace_la_premiere(serveur):
    code, jetons = serveur.salon()
    premiere = Client(serveur, code, jetons[0])
    seconde = Client(serveur, code, jetons[0])
    assert premiere.fermeture() == 4001
    assert seconde.attendre("etat")["presents"].count(True) == 1


def test_arret_brutal_entre_deux_coups(serveur):
    code, jetons = serveur.salon()
    clients = entrer(serveur, code, jetons)
    for _ in range(5):
        tour(clients)
    avant = clients[0].etat
    serveur.tuer()
    serveur.demarrer()
    clients = entrer(serveur, code, jetons)
    assert clients[0].etat["vue"] == avant["vue"]
    assert (clients[0].etat["seq"], clients[0].etat["siege"]) == (5, avant["siege"])
    assert clients[0].etat["echeance"] > 55_000  # 60 s entières
    while clients[0].etat["vue"]["fin"] is None:
        tour(clients)
    assert serveur.http.get(f"/api/v1/relectures/{clients[0].etat['relecture']}").status_code == 200


@pytest.mark.parametrize(("moment", "garde"), [("avant", False), ("apres", True)])
def test_arret_brutal_pendant_une_ecriture(lancer, moment, garde):
    """Tué dans la transaction, puis entre la validation et la diffusion."""
    serveur = lancer(bloquer=moment)
    code, jetons = serveur.salon()
    clients = entrer(serveur, code, jetons)
    tour(clients)
    joueur = next(c for c in clients if c.a_moi)
    place = clients.index(joueur)
    (serveur.dossier / "bloquer").touch()
    envoye = joueur.jouer()
    attendre_fichier(serveur.dossier / "bloque")
    assert joueur.rien()  # rien n'est annoncé avant la fin de l'écriture
    serveur.tuer()
    (serveur.dossier / "bloquer").unlink()
    assert serveur.lire("SELECT count(*) FROM coups") == [(1 + garde,)]
    assert serveur.lire("PRAGMA integrity_check") == [("ok",)]

    serveur.demarrer()
    clients = entrer(serveur, code, jetons)
    assert clients[0].etat["seq"] == 1 + garde
    clients[place].envoyer(**envoye)  # la page renvoie le même coup
    if garde:
        assert clients[place].attendre("etat", "refus")["type"] == "etat"
    for client in clients:
        client.attendre_seq(2)
    assert serveur.lire("SELECT count(*) FROM coups WHERE coup_id = ?", envoye["coup_id"]) == [(1,)]
    tour(clients)


def test_meme_coup_id(serveur):
    clients = entrer(serveur, *serveur.salon())
    a = clients[0]
    envoye = tour(clients)
    a.envoyer(**envoye)
    encore = a.attendre("etat", "refus")
    assert (encore["type"], encore["seq"], encore["evenements"]) == ("etat", 1, [])
    autre = json.loads(json.dumps(envoye))
    autre["coup"]["pose"]["place"] = (autre["coup"]["pose"]["place"] + 1) % 3
    a.envoyer(**autre)
    refus = a.attendre("etat", "refus")
    assert (refus["type"], refus["code"], refus["coup_id"]) == ("refus", "id_reutilise", envoye["coup_id"])
    assert serveur.lire("SELECT count(*) FROM coups") == [(1,)]
    # Le même identifiant chez l'autre joueur est un autre coup.
    clients[1].jouer(coup_id=envoye["coup_id"])
    assert clients[1].attendre_seq(2)["origine"] == "joueur"


def test_deux_coups_simultanes(serveur):
    clients = entrer(serveur, *serveur.salon())
    a, b = clients
    for seq in range(0, 12, 2):
        coup = a.choisir()
        depart = threading.Barrier(2)

        def envoyer(client, coup=coup, depart=depart):
            depart.wait()
            client.jouer(coup)

        fils = [threading.Thread(target=envoyer, args=(c,)) for c in clients]
        for fil in fils:
            fil.start()
        for fil in fils:
            fil.join()
        # b n'a pas la main : hors_tour, ou perime si le coup de a est passé avant.
        assert b.attendre("refus")["code"] in ("hors_tour", "perime")
        for client in clients:
            client.attendre_seq(seq + 1)
        # Deux coups différents du même joueur pour le même tour : le premier seul compte.
        b.jouer()
        b.jouer()
        assert b.attendre("refus")["code"] == "perime"
        for client in clients:
            client.attendre_seq(seq + 2)
    assert a.etat["vue"] == b.etat["vue"]
    assert serveur.lire("SELECT count(*), max(seq) FROM coups") == [(12, 11)]


def test_ecriture_en_echec(lancer):
    """Un autre programme tient la base : l'écriture échoue vraiment (« database is locked »)."""
    serveur = lancer({"attente_base_ms": 200})
    clients = entrer(serveur, *serveur.salon())
    a, b = clients
    verrou = serveur.base()
    verrou.execute("BEGIN IMMEDIATE")
    envoye = a.jouer()
    refus = a.attendre("refus")
    assert (refus["code"], refus["coup_id"]) == ("panne", envoye["coup_id"])
    assert b.rien()  # personne n'a vu un coup qui n'est pas au journal
    corps = {"mode": "solo", "jeton": "0" * 32}
    assert serveur.poster("/salons", corps).status_code == 503
    verrou.execute("ROLLBACK")
    verrou.close()
    a.envoyer(**envoye)
    for client in clients:
        assert client.attendre_seq(1)["origine"] == "joueur"
    assert serveur.lire("SELECT count(*) FROM coups") == [(1,)]
    tour(clients)


def test_restauration_d_une_sauvegarde(serveur, lancer):
    """Copie faite en pleine partie, comme la sauvegarde de nuit, puis reprise sur un autre serveur."""
    code, jetons = serveur.salon()
    clients = entrer(serveur, code, jetons)
    for _ in range(4):
        tour(clients)
    avant = clients[0].etat
    source, copie = serveur.base(), sqlite3.connect(serveur.dossier / "copie.sqlite3")
    source.backup(copie)
    source.close()
    copie.close()
    tour(clients)  # joué après la copie : absent de la restauration

    autre = lancer()
    autre.arreter()
    for reste in autre.dossier.glob("rafalune.sqlite3*"):  # -wal et -shm compris
        reste.unlink()
    shutil.copy(serveur.dossier / "copie.sqlite3", autre.dossier / "rafalune.sqlite3")
    autre.demarrer()
    clients = entrer(autre, code, jetons)
    assert (clients[0].etat["seq"], clients[0].etat["vue"]) == (4, avant["vue"])
    while clients[0].etat["vue"]["fin"] is None:
        tour(clients)
    assert autre.http.get(f"/api/v1/relectures/{clients[0].etat['relecture']}").status_code == 200


def test_relecture_abimee(serveur):
    clients = entrer(serveur, *serveur.salon())
    while clients[0].etat["vue"]["fin"] is None:
        tour(clients)
    adresse = f"/api/v1/relectures/{clients[0].etat['relecture']}"
    base = serveur.base()
    base.execute("UPDATE salons SET empreinte = ?", ("0" * 64,))
    reponse = serveur.http.get(adresse)
    assert (reponse.status_code, reponse.json()["detail"]["code"]) == (500, "relecture_incoherente")
    base.execute("DELETE FROM coups WHERE seq = 3")
    base.close()
    assert serveur.http.get(adresse).status_code == 500


def test_partie_d_anciennes_regles(serveur):
    """Après un changement de règles : la page doit pouvoir le dire, pour une relecture comme en jeu."""
    code, jetons = serveur.salon()
    clients = entrer(serveur, code, jetons)
    while clients[0].etat["vue"]["fin"] is None:
        tour(clients)
    en_cours, jetons_en_cours = serveur.salon()
    base = serveur.base()
    base.execute("UPDATE salons SET regles = regles - 1")
    base.close()
    reponse = serveur.http.get(f"/api/v1/relectures/{clients[0].etat['relecture']}")
    assert (reponse.status_code, reponse.json()["detail"]["code"]) == (410, "partie_illisible")
    page = Client(serveur, en_cours, jetons_en_cours[0], entrer=False)
    page.envoyer(type="entrer", jeton=jetons_en_cours[0])
    assert page.recevoir()["code"] == "partie_illisible"
    assert page.fermeture() == 1008


def test_partie_d_une_ancienne_longueur(serveur):
    """Commencée à 12 tours chacun, une partie les garde : en jeu, après un redémarrage et à la relecture."""
    code, jetons = serveur.salon()
    serveur.tuer()
    base = serveur.base()
    base.execute("UPDATE salons SET reglages = json_set(reglages, '$.tours_par_joueur', 12)")
    base.close()
    serveur.demarrer()
    clients = entrer(serveur, code, jetons)
    for _ in range(18):  # plus que les 16 tours d'une partie d'aujourd'hui
        tour(clients)
    avant = clients[0].etat["vue"]
    assert avant["fin"] is None

    serveur.tuer()
    serveur.demarrer()
    clients = entrer(serveur, code, jetons)
    assert clients[0].etat["vue"] == avant
    assert clients[0].etat["regles"]["tours_par_joueur"] == 12
    while clients[0].etat["vue"]["fin"] is None:
        tour(clients)
    assert clients[0].etat["seq"] == 24

    rejouee = serveur.http.get(f"/api/v1/relectures/{clients[0].etat['relecture']}").json()
    assert rejouee["regles"]["tours_par_joueur"] == 12
    assert len(rejouee["etapes"]) == 24
    assert rejouee["etapes"][-1]["vue"] == clients[0].etat["vue"]


def test_relecture_absente_avant_la_fin(serveur):
    entrer(serveur, *serveur.salon())
    (identifiant,), = serveur.lire("SELECT relecture FROM salons")
    for essai in (identifiant, "A" * 22, "x"):
        assert serveur.http.get(f"/api/v1/relectures/{essai}").status_code == 404
