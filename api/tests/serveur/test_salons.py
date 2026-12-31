"""Création, entrée, lancement, solo et guide."""
import pytest
from outils_serveur import Client, entrer

A, B, C = "a" * 32, "b" * 32, "c" * 32


def creer(serveur, **corps):
    return serveur.poster("/salons", {"mode": "salon", "jeton": A} | corps)


def code_de(reponse):
    return reponse.json()["detail"]["code"]


def test_equipages(serveur):
    liste = serveur.http.get("/api/v1/equipages").json()
    assert len(liste) >= 8
    assert all(set(e) == {"id", "fr", "en"} for e in liste)
    for champ in ("id", "fr", "en"):
        assert len({e[champ] for e in liste}) == len(liste)


def test_salon_du_debut_au_lancement(serveur):
    reponse = creer(serveur, equipage="sterne")
    assert reponse.status_code == 201
    assert reponse.headers["cache-control"] == "no-store"
    salon = reponse.json()
    code = salon["code"]
    assert salon == {"code": code, "mode": "salon", "rang": 0, "equipage": "sterne", "lance": False}
    assert len(code) == 6
    a = Client(serveur, code, A)
    assert a.salon["places"] == [{"rang": 0, "equipage": "sterne", "present": True}]

    assert code_de(serveur.poster(f"/salons/{code}/lancement", {"jeton": A})) == "trop_peu"
    pris = serveur.poster(f"/salons/{code}/sieges", {"jeton": B, "equipage": "sterne"})
    assert (pris.status_code, code_de(pris)) == (409, "equipage_pris")
    assert "sterne" not in pris.json()["detail"]["libres"]
    assert serveur.poster(f"/salons/{code.lower()}/sieges", {"jeton": B}).json()["rang"] == 1
    assert len(a.attendre("salon")["places"]) == 2
    # Le même jeton retrouve sa place, sans en prendre une autre.
    encore = serveur.poster(f"/salons/{code}/sieges", {"jeton": B, "equipage": "heron"})
    assert (encore.status_code, encore.json()["rang"]) == (200, 1)

    refus = serveur.poster(f"/salons/{code}/lancement", {"jeton": B})
    assert (refus.status_code, code_de(refus)) == (403, "pas_createur")
    assert serveur.poster(f"/salons/{code}/lancement", {"jeton": A}).status_code == 200
    assert serveur.poster(f"/salons/{code}/lancement", {"jeton": A}).status_code == 200  # répété
    assert a.attendre("etat")["seq"] == 0
    assert code_de(serveur.poster(f"/salons/{code}/sieges", {"jeton": C})) == "deja_lance"


def test_salon_complet(serveur):
    code, _ = serveur.salon(4, lancer=False)
    reponse = serveur.poster(f"/salons/{code}/sieges", {"jeton": C})
    assert (reponse.status_code, code_de(reponse)) == (409, "complet")


@pytest.mark.parametrize("corps", [
    {}, {"jeton": "court"}, {"jeton": "A" * 32}, {"equipage": "<b>moi</b>"}, {"equipage": "Mon nom"},
    {"mode": "autre"}, {"mode": "solo", "niveau": "dur"}, {"mode": "salon", "niveau": "facile"},
    {"mode": "guide", "carte": 2}, {"mode": "solo", "sac": ["brise"]}, {"mode": "solo", "ordre": [1, 0]},
    {"mode": "solo", "graine": "0"}, {"mode": "guide", "niveau": "normal"},
])
def test_creation_refusee(serveur, corps):
    envoi = {"mode": "salon", "jeton": A} | corps if corps else {}
    reponse = serveur.poster("/salons", envoi)
    assert (reponse.status_code, code_de(reponse)) == (422, "invalide")
    assert envoi.get("jeton", A) not in reponse.text
    assert serveur.lire("SELECT count(*) FROM salons") == [(0,)]


@pytest.mark.parametrize("niveau", ["facile", "normal", None])
def test_solo_en_un_appel(serveur, niveau):
    corps = {"mode": "solo", "jeton": A} | ({"niveau": niveau} if niveau else {})
    salon = serveur.poster("/salons", corps).json()
    assert salon["lance"]
    a = Client(serveur, salon["code"], A)
    assert a.salon["niveau"] == (niveau or "normal")
    while True:
        etat = a.attendre("etat")
        if etat["vue"]["fin"]:
            break
        if a.a_moi:
            a.jouer()
    origines = serveur.lire("SELECT origine, count(*) FROM coups GROUP BY origine ORDER BY origine")
    assert origines == [("automate", 12), ("joueur", 12)]
    assert serveur.http.get(f"/api/v1/relectures/{etat['relecture']}").status_code == 200


def test_guide(serveur):
    """Le scénario de JEU-regles.md, jusqu'au score 13/12, puis la suite contre Facile."""
    code = serveur.poster("/salons", {"mode": "guide", "jeton": A}).json()["code"]
    a = Client(serveur, code, A)
    a.attendre("etat")
    assert (a.etat["siege"], a.etat["vue"]["carte"], a.etat["vue"]["offre"][0]) == (0, 1, "brise")
    a.jouer({"pose": {"place": 0, "dir": 0, "case": [1, 0]}, "trajet": [[1, 0], [2, 0], [3, 0]]})
    a.attendre_seq(2)
    assert a.etat["vue"]["joueurs"][1]["case"] == [2, -2]
    a.jouer({"pose": {"place": 0, "dir": 2, "case": [2, 1]}, "trajet": [[2, 1], [1, 2]]})
    a.attendre_seq(4)
    assert {"type": "balise", "siege": 0, "case": [3, 0], "points": 1} in a.etat["evenements"]
    assert [j["score"]["total"] for j in a.etat["vue"]["joueurs"]] == [13, 12]
    assert a.etat["vue"]["joueurs"][0]["energie"] == 0
    a.jouer({"pose": {"place": 0, "dir": 0, "case": a.etat["vue"]["poses"][0]}, "trajet": []})
    while not a.attendre_seq(a.etat["seq"] + 1)["vue"]["fin"]:
        if a.a_moi:
            a.jouer()


def test_guide_quand_la_personne_fait_autre_chose(serveur):
    code = serveur.poster("/salons", {"mode": "guide", "jeton": A}).json()["code"]
    a = Client(serveur, code, A)
    a.attendre("etat")
    # Prend la case que le scénario réserve à l'adversaire.
    a.jouer({"pose": {"place": 0, "dir": 0, "case": [1, -1]}, "trajet": []})
    while not a.attendre_seq(a.etat["seq"] + 1)["vue"]["fin"]:
        if a.a_moi:
            a.jouer()


def test_erreurs_http_au_meme_format(serveur):
    for methode, chemin, statut, code in [
        ("GET", "/api/v1/rien", 404, "chemin_inconnu"), ("GET", "/api/v1/salons", 405, "methode_refusee"),
        ("POST", "/api/v1/salons/ZZZZZZ/sieges", 404, "inconnu"),
        ("POST", "/api/v1/salons/trop-long/sieges", 404, "inconnu"),
    ]:
        reponse = serveur.http.request(methode, chemin, json={"jeton": A} if methode == "POST" else None)
        assert (reponse.status_code, code_de(reponse)) == (statut, code)
        assert reponse.json()["detail"]["message"]


def test_openapi_decrit_les_refus(serveur):
    chemins = serveur.http.get("/api/openapi.json").json()["paths"]
    assert set(chemins) == {
        "/api/v1/equipages", "/api/v1/salons", "/api/v1/salons/{code}/sieges",
        "/api/v1/salons/{code}/lancement", "/api/v1/relectures/{identifiant}", "/health",
    }
    assert {"201", "422", "429", "503"} <= set(chemins["/api/v1/salons"]["post"]["responses"])
    assert {"200", "201", "404", "409", "429"} <= set(
        chemins["/api/v1/salons/{code}/sieges"]["post"]["responses"])


def test_base_creee_au_demarrage(serveur):
    """La sauvegarde de nuit exige une base et des tables, même avant la première partie."""
    tables = {nom for (nom,) in serveur.lire("SELECT name FROM sqlite_master WHERE type = 'table'")}
    assert {"salons", "sieges", "coups", "controles"} <= tables
    assert serveur.lire("PRAGMA journal_mode") == [("wal",)]


def test_quatre_places(serveur):
    clients = entrer(serveur, *serveur.salon(4))
    assert sorted(c.etat["siege"] for c in clients) == [0, 1, 2, 3]
