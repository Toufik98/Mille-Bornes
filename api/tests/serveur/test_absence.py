"""Délai, coup par défaut, automate, retour, partie figée, nettoyage."""
import time

import pytest
from outils_serveur import Client, attendre_fichier, entrer, tour

JOUR = 86400


def partie_ou_b_dort(serveur):
    """a joue toujours, b reste connecté sans jouer jusqu'à ce que l'automate le remplace."""
    code, jetons = serveur.salon()
    a, b = entrer(serveur, code, jetons)
    origines = []
    while not (a.etat["vue"]["joueurs"][1]["automate"]):
        if a.a_moi:
            seq = a.etat["seq"]
            a.jouer()
            a.attendre_seq(seq + 1)
        else:
            a.attendre_seq(a.etat["seq"] + 1)
            origines.append(a.etat["origine"])
    return code, jetons, a, b, origines


def test_trois_absences_puis_automate_puis_retour(lancer):
    serveur = lancer({"tour_s": 0.4})
    _, _, a, b, origines = partie_ou_b_dort(serveur)
    assert origines == ["defaut"] * 3
    seq = a.etat["seq"]
    a.jouer()
    a.attendre_seq(seq + 2)
    assert a.etat["origine"] == "automate"
    b.envoyer(type="reprendre")
    a.attendre("etat", si=lambda m: not m["vue"]["joueurs"][1]["automate"])
    # Le compte repart de zéro : l'absence suivante est un coup par défaut, pas l'automate.
    a.attendre("etat", si=lambda m: m["origine"] == "defaut")
    controles = serveur.lire("SELECT siege, automate FROM controles ORDER BY id")
    assert controles[:2] == [(1, 1), (1, 0)]


def test_un_coup_joue_remet_le_compte_a_zero(lancer):
    serveur = lancer({"tour_s": 0.5})
    a, b = entrer(serveur, *serveur.salon())
    for tour_de_b in range(6):
        seq = a.etat["seq"]
        a.jouer()
        a.attendre_seq(seq + 1)
        b.attendre_seq(seq + 1)
        if tour_de_b == 2:
            b.jouer()
        a.attendre_seq(seq + 2)
        b.attendre_seq(seq + 2)
        assert a.etat["origine"] == ("joueur" if tour_de_b == 2 else "defaut")
        assert a.etat["vue"]["joueurs"][1]["automate"] == (tour_de_b == 5)


def test_retour_pendant_le_calcul_de_l_automate(lancer):
    """La place est rendue avant que l'automate réponde : son coup est écarté."""
    serveur = lancer({"tour_s": 1.5}, automate_lent=0.8)
    code, jetons, a, b, _ = partie_ou_b_dort(serveur)
    jeton_b = jetons[b.salon["rang"]]
    b.fermer()
    a.jouer()
    attendre_fichier(serveur.dossier / "calcul")
    seq = a.etat["seq"] + 1
    b = Client(serveur, code, jeton_b)
    b.attendre_seq(seq)
    assert not b.etat["vue"]["joueurs"][1]["automate"]
    assert b.etat["echeance"] > 1000  # un délai entier pour qui revient
    time.sleep(1)  # l'automate a fini son calcul
    assert serveur.lire("SELECT origine FROM coups WHERE seq = ?", seq) == []
    b.jouer()
    assert b.attendre_seq(seq + 1)["origine"] == "joueur"


def test_delai_depasse_pendant_une_ecriture(lancer):
    """Le coup de la personne s'écrit quand son délai expire : il compte, et lui seul."""
    serveur = lancer({"tour_s": 1}, ecriture_lente=1.2)
    clients = entrer(serveur, *serveur.salon())
    (serveur.dossier / "lent").touch()
    clients[0].jouer()
    time.sleep(0.6)
    (serveur.dossier / "lent").unlink()
    assert clients[1].attendre_seq(1)["origine"] == "joueur"
    assert clients[1].attendre_seq(2)["origine"] == "defaut"  # tour suivant, personne ne joue
    assert serveur.lire("SELECT seq, siege, origine FROM coups WHERE seq < 2") == [
        (0, 0, "joueur"), (1, 1, "defaut")]
    assert "écriture impossible" not in serveur.trace.read_text()


def test_coup_du_serveur_qui_ne_s_ecrit_pas(lancer):
    """Base tenue par un autre programme quand le délai expire : nouvel essai, puis la partie continue."""
    serveur = lancer({"tour_s": 0.5, "attente_base_ms": 100, "nouvel_essai_s": 0.3})
    a, _ = entrer(serveur, *serveur.salon())
    verrou = serveur.base()
    verrou.execute("BEGIN IMMEDIATE")
    assert a.rien(1.2)
    assert "écriture impossible" in serveur.trace.read_text()
    verrou.execute("ROLLBACK")
    verrou.close()
    assert a.attendre_seq(1, delai=3)["origine"] == "defaut"


def test_tous_partis_pendant_le_calcul(lancer):
    serveur = lancer({"tour_s": 0.4}, automate_lent=0.8)
    _, _, a, b, _ = partie_ou_b_dort(serveur)
    a.jouer()
    attendre_fichier(serveur.dossier / "calcul")
    a.fermer()
    b.fermer()
    time.sleep(1.2)
    assert serveur.lire("SELECT count(*) FROM coups WHERE origine = 'automate'") == [(0,)]


def test_retour_juste_apres_l_automate(lancer):
    """Le coup de l'automate est passé d'abord : celui de la personne est périmé, état joint."""
    serveur = lancer({"tour_s": 0.4})
    _, _, a, b, _ = partie_ou_b_dort(serveur)
    seq = a.etat["seq"] + 1
    a.jouer()
    b.attendre_seq(seq + 1)
    b.jouer(seq=seq)
    refus = b.attendre("refus")
    assert refus["code"] == "perime"
    assert b.attendre("etat")["seq"] >= seq + 1
    assert serveur.lire("SELECT origine FROM coups WHERE seq = ?", seq) == [("automate",)]


@pytest.mark.parametrize("essai", range(5))
def test_retour_et_automate_au_meme_instant(lancer, essai):
    """Qui passe d'abord n'est pas fixé ; il y a toujours un seul coup, et la place est rendue."""
    serveur = lancer({"tour_s": 0.4}, automate_lent=0.05)
    _, _, a, b, _ = partie_ou_b_dort(serveur)
    b.attendre_seq(a.etat["seq"])
    seq = a.etat["seq"] + 1
    a.jouer()
    b.attendre_seq(seq)
    time.sleep(0.03 + essai * 0.01)
    if b.etat["seq"] == seq:
        b.jouer()
    b.attendre_seq(seq + 1)
    assert serveur.lire("SELECT count(*) FROM coups WHERE seq = ?", seq) == [(1,)]
    b.envoyer(type="reprendre")
    b.attendre("etat", si=lambda m: not m["vue"]["joueurs"][1]["automate"])


def test_partie_figee_sans_personne(lancer):
    serveur = lancer({"tour_s": 0.3})
    code, jetons = serveur.salon()
    clients = entrer(serveur, code, jetons)
    seq = tour(clients)["seq"] + 1
    for client in clients:
        client.fermer()
    time.sleep(1)
    joues = serveur.lire("SELECT count(*) FROM coups")[0][0]
    assert joues == seq
    a = Client(serveur, code, jetons[0])
    assert a.attendre("etat")["echeance"] > 200
    a.attendre_seq(joues + 1, delai=3)


def test_automate_reprend_apres_redemarrage(lancer):
    serveur = lancer({"tour_s": 0.4}, automate_lent=30)
    code, jetons, a, b, _ = partie_ou_b_dort(serveur)
    jeton_a = jetons[a.salon["rang"]]
    seq = a.etat["seq"] + 1
    b.fermer()
    a.jouer()
    attendre_fichier(serveur.dossier / "calcul")
    serveur.tuer()  # le coup de l'automate n'est pas au journal
    serveur.demarrer(automate_lent=0.001)
    a = Client(serveur, code, jeton_a)
    assert a.attendre_seq(seq + 1)["origine"] == "automate"


def test_le_delai_ne_joue_pas_en_solo(lancer):
    serveur = lancer({"tour_s": 0.2})
    jeton = "ab" * 16
    code = serveur.poster("/salons", {"mode": "solo", "jeton": jeton}).json()["code"]
    a = Client(serveur, code, jeton)
    a.attendre("etat", si=lambda m: m["vue"]["actif"] == m["siege"])
    assert a.etat["echeance"] is None
    assert a.rien(0.8)


def test_nettoyage(serveur):
    attente, jetons = serveur.salon(lancer=False)
    abandon, _ = serveur.salon()
    finie, jetons_finie = serveur.salon()
    clients = entrer(serveur, finie, jetons_finie)
    while clients[0].etat["vue"]["fin"] is None:
        tour(clients)
    for client in clients:
        client.fermer()

    def vieillir(secondes):
        serveur.arreter()
        base = serveur.base()
        base.execute("UPDATE salons SET vu_le = vu_le - ?, fini_le = fini_le - ?", (secondes, secondes))
        base.close()
        serveur.demarrer()  # le nettoyage passe au démarrage, puis toutes les 10 minutes
        return {code for (code,) in serveur.lire("SELECT code FROM salons")}

    assert vieillir(29 * 60) == {attente, abandon, finie}
    assert vieillir(2 * 60) == {abandon, finie}
    assert vieillir(JOUR) == {finie}
    assert vieillir(28 * JOUR) == {finie}
    assert vieillir(JOUR) == set()
    for table in ("sieges", "coups", "controles"):
        assert serveur.lire(f"SELECT count(*) FROM {table}") == [(0,)]
    assert serveur.poster(f"/salons/{attente}/sieges", {"jeton": jetons[0]}).status_code == 404
