"""Limites, adresse du visiteur et discrétion des journaux."""
import json
import time

import pytest
from outils_serveur import Client, entrer
from websockets.exceptions import InvalidStatus

from app.limites import Limites, Seau, Visiteurs

A = "a" * 32
UN, DEUX = "203.0.113.7", "198.51.100.9"


def solo(serveur, transmis=None, mode="solo"):
    entetes = {"X-Forwarded-For": transmis} if transmis else {}
    return serveur.poster("/salons", {"mode": mode, "jeton": A}, **entetes)


def test_nombres_du_cahier():
    l = Limites()
    assert (l.tour_s, l.absences, l.entree_s, l.message_octets) == (60, 3, 5, 4096)
    assert (l.messages_s, l.messages_rafale, l.apercus_s, l.apercus_rafale) == (5, 20, 10, 30)
    assert (l.salons_par_heure, l.connexions_par_adresse, l.connexions) == (10, 20, 800)
    assert (l.parties_actives, l.parties_conservees) == (200, 10_000)
    assert l.solos_par_heure > l.salons_par_heure
    assert (l.attente_s, l.abandon_s, l.finie_s) == (1800, 86_400, 30 * 86_400)


def test_seau():
    seau = Seau(5, 20)
    assert [seau.prendre(0) for _ in range(21)] == [True] * 20 + [False]
    assert [seau.prendre(1) for _ in range(6)] == [True] * 5 + [False]


@pytest.mark.parametrize(("pair", "transmis", "attendu"), [
    ("172.18.0.5", UN, UN),                       # Caddy, réseau Docker
    ("172.18.0.5", f"1.2.3.4, {UN}", UN),         # seule la valeur ajoutée par Caddy compte
    ("172.18.0.5", "n'importe quoi", "172.18.0.5"),
    ("172.18.0.5", None, "172.18.0.5"),
    (DEUX, UN, DEUX),                             # pas un proxy : en-tête ignoré
    ("172.18.0.5", "::ffff:203.0.113.7", UN),
    ("172.18.0.5", "2001:db8:1:2:3::4", "2001:db8:1:2::"),  # un /64 = un visiteur
])
def test_adresse_du_visiteur(pair, transmis, attendu):
    visiteurs = Visiteurs(Limites())
    assert visiteurs.adresse(pair, [transmis] if transmis else []) == attendu


def test_deux_adresses_et_entete_falsifie(lancer):
    serveur = lancer({"solos_par_heure": 3})
    # Caddy écrit l'adresse réelle en dernier ; le visiteur change ce qui précède.
    essais = [solo(serveur, f"10.9.8.{i}, {UN}").status_code for i in range(4)]
    assert essais == [201, 201, 201, 429]
    assert solo(serveur, DEUX).status_code == 201


def test_salons_par_heure(lancer):
    serveur = lancer({"salons_par_heure": 2, "solos_par_heure": 4})
    assert [solo(serveur, UN, "salon").status_code for _ in range(3)] == [201, 201, 429]
    refus = solo(serveur, UN, "salon")
    assert refus.json()["detail"]["code"] == "debit"
    assert int(refus.headers["retry-after"]) > 0
    assert solo(serveur, UN).status_code == 201  # le solo a sa propre limite, plus haute


def test_codes_essayes_au_hasard(lancer):
    serveur = lancer({"codes_rates": 3})
    code, jetons = serveur.salon()
    entete = {"X-Forwarded-For": UN}
    essais = [serveur.poster("/salons/ZZZZZZ/sieges", {"jeton": A}, **entete).status_code for _ in range(4)]
    assert essais == [404, 404, 404, 429]
    # Plus de réponse utile, même pour un code qui existe ; une autre adresse n'est pas touchée.
    assert serveur.poster(f"/salons/{code}/sieges", {"jeton": A}, **entete).status_code == 429
    assert serveur.poster(f"/salons/{code}/sieges", {"jeton": A}, **{"X-Forwarded-For": DEUX}).status_code == 409
    # Un joueur de la partie, derrière la même adresse, rentre quand même.
    assert Client(serveur, code, jetons[0], additional_headers=entete).salon["rang"] == 0


def test_ws_code_inconnu_ou_mauvais_jeton(serveur):
    code, _ = serveur.salon()
    refus = []
    for essai in ("ZZZZZZ", code):
        client = Client(serveur, essai, A, entrer=False)
        client.envoyer(type="entrer", jeton=A)
        refus.append(client.recevoir())
        assert client.fermeture() == 1008
    assert refus[0] == refus[1] == {"v": 1, "type": "refus", "code": "inconnu"}


@pytest.mark.parametrize("premier", ['{"v":1,"type":"reprendre"}', "{", '{"v":1,"type":"entrer","jeton":3}'])
def test_ws_premier_message_autre_que_entrer(serveur, premier):
    code, _ = serveur.salon()
    client = Client(serveur, code, A, entrer=False)
    client.ws.send(premier)
    assert client.recevoir()["code"] == "illegal"
    assert client.fermeture() == 1008


def test_entree_sous_un_delai(lancer):
    serveur = lancer({"entree_s": 0.3})
    code, _ = serveur.salon()
    client = Client(serveur, code, A, entrer=False)
    debut = time.monotonic()
    assert client.fermeture() == 1008
    assert time.monotonic() - debut < 3


def test_connexions(lancer):
    serveur = lancer({"connexions_par_adresse": 2, "connexions": 3})
    code, _ = serveur.salon()

    def ouvrir(adresse):
        return Client(serveur, code, A, entrer=False, additional_headers={"X-Forwarded-For": adresse})

    ouvertes = [ouvrir(UN), ouvrir(UN)]
    refusee = ouvrir(UN)
    assert refusee.recevoir()["code"] == "sature"
    assert refusee.fermeture() == 1013
    ouvertes.append(ouvrir(DEUX))
    assert ouvrir("192.0.2.1").fermeture() == 1013  # limite de tout le serveur
    ouvertes[0].fermer()
    time.sleep(0.2)
    assert ouvrir(UN).rien()  # la place est rendue


def test_debit_des_messages(serveur):
    a, _ = entrer(serveur, *serveur.salon())
    for _ in range(30):
        a.envoyer(type="reprendre")
    assert a.attendre("refus")["code"] == "debit"
    pose = {"place": 0, "dir": 0, "case": a.etat["vue"]["poses"][0]}
    a.recus.clear()
    for ref in range(1, 61):
        a.envoyer(type="apercu", ref=ref, seq=0, pose=pose, trajet=[])
    a.attendre("refus", si=lambda m: "ref" in m)
    assert sum('"type":"apercu"' in t for t in a.recus) >= 25  # compte à part des autres messages


def test_debit_insistant(lancer):
    serveur = lancer({"messages_s": 0.01, "refus_avant_fermeture": 10})
    a, _ = entrer(serveur, *serveur.salon())
    for _ in range(40):
        a.envoyer(type="reprendre")
    assert a.fermeture() == 1008


def test_messages_trop_gros(serveur):
    a, _ = entrer(serveur, *serveur.salon())
    a.ws.send("x" * 4097)
    assert a.fermeture() == 1009
    gros = json.dumps({"mode": "solo", "jeton": A, "equipage": "x" * 5000})
    for corps in (gros, iter([gros.encode()])):  # avec, puis sans Content-Length
        reponse = serveur.http.post(
            "/api/v1/salons", content=corps, headers={"Content-Type": "application/json"})
        assert (reponse.status_code, reponse.json()["detail"]["code"]) == (413, "trop_gros")


def test_origine(serveur):
    code, jetons = serveur.salon()
    ici = f"http://127.0.0.1:{serveur.port}"
    assert Client(serveur, code, jetons[0], origin=ici).salon["rang"] == 0
    for autre in ("https://ailleurs.example", "null", f"http://127.0.0.1:{serveur.port + 1}"):
        with pytest.raises(InvalidStatus) as refus:
            Client(serveur, code, jetons[0], origin=autre)
        assert refus.value.response.status_code == 403
        reponse = serveur.poster("/salons", {"mode": "solo", "jeton": A}, Origin=autre)
        assert (reponse.status_code, reponse.json()["detail"]["code"]) == (403, "origine")


def test_parties_actives(lancer):
    serveur = lancer({"parties_actives": 1})
    code, jetons = serveur.salon()
    libre, jetons_libre = serveur.salon()  # personne n'y est connecté : elle ne compte pas
    a = Client(serveur, code, jetons[0])
    reponse = solo(serveur)
    assert (reponse.status_code, reponse.json()["detail"]["code"]) == (503, "sature")
    refuse = Client(serveur, libre, jetons_libre[0], entrer=False)
    refuse.envoyer(type="entrer", jeton=jetons_libre[0])
    assert refuse.recevoir()["code"] == "sature"
    assert refuse.fermeture() == 1013
    assert Client(serveur, code, jetons[1]).salon["rang"] == 1  # l'autre joueur entre toujours
    a.fermer()


def test_parties_conservees(lancer):
    serveur = lancer({"parties_conservees": 2})
    assert [solo(serveur).status_code for _ in range(3)] == [201, 201, 503]


def test_ni_adresse_ni_jeton_ecrits(lancer):
    serveur = lancer({"codes_rates": 1})
    entete = {"X-Forwarded-For": UN}
    code = solo(serveur, UN).json()["code"]
    a = Client(serveur, code, A, additional_headers=entete)
    a.attendre("etat")
    a.ws.send("{")
    a.attendre("refus")
    serveur.poster("/salons/ZZZZZZ/sieges", {"jeton": A}, **entete)
    serveur.poster("/salons/ZZZZZZ/sieges", {"jeton": A}, **entete)
    a.fermer()
    serveur.arreter()
    fichiers = [f for f in serveur.dossier.iterdir() if f.is_file()]
    assert len(fichiers) >= 2
    for fichier in fichiers:
        octets = fichier.read_bytes()
        assert not [s for s in (UN, "127.0.0.1", A) if s.encode() in octets], fichier.name
    assert code not in serveur.trace.read_text()
