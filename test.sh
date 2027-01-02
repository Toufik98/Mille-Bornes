#!/usr/bin/env bash
# Tests de chaque image, puis essai de l'ensemble. E2E=1 ajoute les navigateurs (npm ci dans web/ d'abord). Identique sur le poste et en CI.
# Projet Compose séparé et port libre : l'instance locale et ses données ne bougent pas.
set -euo pipefail
cd "$(dirname "$0")"
export TAG=${TAG:-dev} COMPOSE_PROJECT_NAME=rafalune-test PORT=0
# Les images livrées restent, pour scan.sh et la publication : « --rmi local » les retirerait aussi.
nettoyer() {
  docker compose --profile jobs --profile test down --volumes
  docker image rm --no-prune "$COMPOSE_PROJECT_NAME-test-api" "$COMPOSE_PROJECT_NAME-test-web" || true
}
trap nettoyer EXIT
docker compose --profile test build
docker compose up -d --wait
address=$(docker compose port proxy 8080)
get() { curl -fsS --retry 5 --retry-connrefused --retry-delay 1 "http://${address}/projects/rafalune$1"; }

get / | grep -q '<base href="/projects/rafalune/">'
# Salon et relecture sont des paramètres ; toute autre adresse est une vraie erreur 404, avec un lien vers l'accueil.
for page in '/?salon=ABCDEF' '/?relecture=abc' '/en/?salon=ABCDEF' '/en/?relecture=abc'; do
  get "$page" | grep -q 'src="app/main.js"'
done
for page in '/un/lien/profond ./' '/en/a/deep/link en/'; do
  reponse=$(curl -sS -w '%{http_code}' "http://${address}/projects/rafalune${page% *}")
  [[ $reponse == *404 && $reponse == *"class=\"bouton\" href=\"${page#* }\""* ]] || { echo "${page% *} : 404 avec un lien attendu" >&2; exit 1; }
done
get /health | grep -q "\"version\":\"$TAG\""
if get /absent.js 2>/dev/null; then echo "Un fichier absent doit répondre 404" >&2; exit 1; fi
get /api/openapi.json | grep -q '"openapi"'
# Les durées écrites dans les pages Règles et Méthode sont celles que le serveur applique.
docker compose exec -T rafalune-api python - <<'PYTHON'
from urllib.request import urlopen

from app.limites import Limites

l = Limites()
attente, abandon, finie = l.attente_s / 60, l.abandon_s / 3600, l.finie_s / 86_400
for page, phrases in {
    "guide/": [f"dure au plus {l.tour_s:g} secondes", f"Après {l.absences} tours de suite"],
    "en/guide/": [f"lasts at most {l.tour_s:g} seconds", f"After {l.absences} turns in a row"],
    "methode/": [f"après {attente:g} minutes sans personne", f"après {abandon:g} heures sans personne", f"gardée {finie:g} jours"],
    "en/method/": [f"after {attente:g} minutes with nobody", f"after {abandon:g} hours with nobody", f"kept for {finie:g} days"],
}.items():
    texte = urlopen(f"http://proxy:8080/projects/rafalune/{page}").read().decode()
    for phrase in phrases:
        assert phrase in texte, f"{page} devrait dire : {phrase}"
PYTHON
# Les nombres et l'exemple de la page Règles sont ceux du moteur.
docker compose exec -T rafalune-api python - <<'PYTHON'
import re
from urllib.request import urlopen

from app.moteur import appliquer, nouvelle, reglages_par_defaut, vue
from app.moteur.plateau import COMPOSITION, COUT, INTERDIT, NB_TUILES, TYPES, coder

r = reglages_par_defaut(2)
assert r.beneficiaire == "presents" and len(set(r.energies)) == 1
attendus = {f"tours-{n}": reglages_par_defaut(n).tours_par_joueur for n in (2, 3, 4)} | {
    "energies": r.energies[0], "tuiles": NB_TUILES,
    **{c: v for c, v in r.en_dict().items() if c not in ("energies", "beneficiaire", "tours_par_joueur")},
    **{f"tuiles-{t}": n for t, n in COMPOSITION.items()},
    "cout-sans": {*COUT[0]}.pop(),
}
# Coût d'une sortie selon l'écart au vent : 0 dans son sens, 3 à l'opposé. La fourche porte deux sens.
for tuile, sorties in {"brise": (0, 1, 2, 3), "fourche": (0, 2, 3), "tourbillon": (0,)}.items():
    for ecart, sortie in enumerate(sorties):
        attendus[f"cout-{tuile}-{ecart}"] = COUT[coder(tuile, 0)][sortie]
assert len({*COUT[0]}) == 1 and {*COUT[coder("tourbillon", 0)]} == {0}
assert sorted(COUT[coder("fourche", 0)]) == [0, 0, 1, 1, 2, 2]


def jouer(*coups):
    """Carte de l'exemple, deux équipages au Port : points et élans après chaque coup, et coût de ses pas."""
    poses, sac = [c[0] for c in coups], ["brise"] * 14 + ["fourche"] * 8 + ["tourbillon"] * 4
    etat, etats = nouvelle("exemple", ["A", "B"], carte=1, ordre=[0, 1], sac=sac), []
    for (case, sens), trajet in zip(poses, (c[1] for c in coups)):
        etat, evenements = appliquer(etat, {"pose": {"place": 0, "dir": sens, "case": case}, "trajet": trajet})
        etats.append([(j["score"]["total"], j["energie"]) for j in vue(etat)["joueurs"]] + [[e["cout"] for e in evenements if e["type"] == "pas"]])
    return etats


a1, _, a2, b2 = jouer(
    (([1, 0], 0), [[1, 0], [2, 0], [3, 0]]), (([1, -1], 5), [[1, -1], [2, -2]]),
    (([2, 1], 2), [[2, 1], [1, 2]]), (([2, -1], 1), [[2, -1], [2, 0], [3, 0]]))
arret = jouer((([1, 0], 0), [[1, 0]]), (([-1, 0], 3), []), (([2, 1], 2), [[2, 0], [3, 0]]))[-1]
exemple = {"exemple-1": a1[0][0], "elan-1": a1[0][1], "exemple-2": a2[0][0], "elan-2": a2[0][1],
           "exemple-3": b2[0][0], "exemple-arret": arret[0][0],
           **{f"pas-{i}": cout for i, cout in enumerate(a1[2] + a2[2], 1)}}
assert TYPES == ("brise", "fourche", "tourbillon")
for page, interdit in {"guide/": "interdit", "en/guide/": "not allowed"}.items():
    texte = urlopen(f"http://proxy:8080/projects/rafalune/{page}").read().decode()
    lus = dict(re.findall(r'data-regle="([^"]+)">([^<]+)<', texte))
    voulus = {c: interdit if c.startswith("cout") and v == INTERDIT else str(v) for c, v in (attendus | exemple).items()}
    assert lus == voulus, (page, {c: (lus.get(c), voulus.get(c)) for c in lus.keys() | voulus if lus.get(c) != voulus.get(c)})
PYTHON
# À travers le proxy, au chemin public : une partie solo survit à l'arrêt brutal du serveur.
jouer() {
  docker compose exec -T rafalune-api python - "$@" <<'PYTHON'
import json
import sys
import urllib.request

from app.automate import choisir
from app.moteur import Reglages
from websockets.sync.client import connect

BASE, JETON = "proxy:8080/projects/rafalune/api/v1", "0123456789abcdef" * 2
if len(sys.argv) == 1:
    demande = urllib.request.Request(
        f"http://{BASE}/salons", json.dumps({"mode": "solo", "jeton": JETON}).encode(),
        {"Content-Type": "application/json", "Origin": "http://proxy:8080"})
    code, attendu = json.load(urllib.request.urlopen(demande))["code"], 0
else:
    code, attendu = sys.argv[1], int(sys.argv[2])
with connect(f"ws://{BASE}/salons/{code}/ws", origin="http://proxy:8080") as ws:
    def etat(seq):
        while (m := json.loads(ws.recv(timeout=15)))["type"] != "etat" or m["seq"] < seq:
            assert m["type"] != "refus", m
        return m

    ws.send(json.dumps({"v": 1, "type": "entrer", "jeton": JETON}))
    m = etat(attendu)
    while m["vue"]["actif"] != m["siege"]:
        m = etat(m["seq"] + 1)
    regles = Reglages(**{c: v for c, v in m["regles"].items() if c != "version"})
    ws.send(json.dumps({"v": 1, "type": "coup", "coup_id": f"essai-{m['seq']}", "seq": m["seq"],
                        "coup": choisir(m["vue"], regles)}))
    print(code, etat(m["seq"] + 1)["seq"])
PYTHON
}
reprise=$(jouer)
docker compose kill -s KILL rafalune-api
docker compose up -d --wait
# shellcheck disable=SC2086 # deux mots : le code du salon et le nombre de coups joués
jouer $reprise >/dev/null

# Deux navigateurs, dont une partie où l'API est tuée puis relancée.
if [ -n "${E2E:-}" ]; then
  export ADRESSE=$address
  export REDEMARRER="docker compose -f $PWD/docker-compose.yml kill -s KILL rafalune-api && docker compose -f $PWD/docker-compose.yml up -d --no-build --wait rafalune-api"
  # L'essai qui tue l'API passe seul, après les autres : il couperait leurs parties.
  (cd web && npx playwright test --workers=2 --grep-invert @panne && npx playwright test --grep @panne)
else
  echo "NON VÉRIFIÉ ici : la page dans un navigateur (E2E=1 ./test.sh)"
fi

# Adresse du visiteur derrière Caddy : un en-tête falsifié ne change pas de compte (10 salons
# par heure), alors qu'un autre conteneur, donc une autre adresse, a encore le sien.
docker compose exec -T rafalune-api python - <<'PYTHON'
import json
import urllib.error
import urllib.request

statuts = []
for i in range(11):
    demande = urllib.request.Request(
        "http://proxy:8080/projects/rafalune/api/v1/salons",
        json.dumps({"mode": "salon", "jeton": f"{i:032x}"}).encode(),
        {"Content-Type": "application/json", "X-Forwarded-For": f"203.0.113.{i}"})
    try:
        statuts.append(urllib.request.urlopen(demande).status)
    except urllib.error.HTTPError as erreur:
        statuts.append(erreur.code)
assert statuts == [201] * 10 + [429], statuts
PYTHON
docker compose exec -T rafalune-web wget -q -O - --header 'Content-Type: application/json' \
  --post-data '{"mode":"salon","jeton":"ffffffffffffffffffffffffffffffff"}' \
  http://proxy:8080/projects/rafalune/api/v1/salons | grep -q '"code"'

# Rien à dire en marche normale : ni adresse, ni code de salon, ni erreur.
if docker compose logs --no-log-prefix rafalune-api | grep .; then
  echo "Le serveur a écrit dans son journal" >&2; exit 1
fi
