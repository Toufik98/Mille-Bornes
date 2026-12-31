"""API publique du jeu : création, entrée, lancement, partie (WebSocket) et relecture."""
import asyncio
import json
import re
import time
from contextlib import suppress
from typing import Annotated, Literal

from fastapi import APIRouter, Request, Response, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, ConfigDict, Field, model_validator

from .limites import Seau
from .salons import EQUIPAGES, SALON, SOLO, Refus

router = APIRouter()

STATUTS = {
    "origine": (403, "Requête venue d'un autre site."),
    "pas_createur": (403, "Seule la personne qui a créé le salon peut lancer la partie."),
    "inconnu": (404, "Introuvable, effacé, ou pas encore visible."),
    "chemin_inconnu": (404, "Ce chemin n'existe pas."),
    "methode_refusee": (405, "Méthode refusée sur ce chemin."),
    "complet": (409, "Le salon a déjà quatre joueurs."),
    "deja_lance": (409, "La partie a déjà commencé."),
    "equipage_pris": (409, "Un autre joueur a choisi cet équipage."),
    "trop_peu": (409, "Il faut au moins deux joueurs."),
    "trop_gros": (413, "Corps de plus de 4096 octets."),
    "invalide": (422, "Demande mal formée."),
    "debit": (429, "Trop de demandes depuis cette adresse."),
    "relecture_incoherente": (500, "Le journal de cette partie ne redonne pas son résultat."),
    "partie_illisible": (410, "Les règles ont changé depuis cette partie, ou son journal est abîmé."),
    "panne": (503, "Rien n'a été enregistré ; recommencer avec la même demande."),
    "sature": (503, "Le serveur est plein ; réessayer plus tard."),
}


def snapshot() -> dict | None:
    return None


# --- HTTP ---------------------------------------------------------------------

class Detail(BaseModel):
    code: Literal[tuple(STATUTS)]
    message: str
    libres: list[str] | None = Field(None, description="Équipages encore libres (equipage_pris).")
    champs: list[str] | None = Field(None, description="Champs en cause (invalide).")


class Erreur(BaseModel):
    detail: Detail


def refus_possibles(*codes):
    """Réponses OpenAPI de ces refus."""
    parts = {}
    for code in ("origine", "trop_gros", "invalide", "debit", *codes):
        statut, texte = STATUTS[code]
        parts.setdefault(statut, []).append(f"`{code}` : {texte}")
    return {s: {"model": Erreur, "description": " ".join(t)} for s, t in sorted(parts.items())}


Jeton = Annotated[str, Field(
    pattern="^[0-9a-f]{32}$",
    description="128 bits tirés par le navigateur. Seul son SHA-256 est gardé.",
)]
Equipage = Annotated[
    Literal[tuple(EQUIPAGES)] | None, Field(description="Voir /equipages ; sans choix, tiré au hasard.")
]


class Demande(BaseModel):
    model_config = ConfigDict(extra="forbid")


class DemandeSalon(Demande):
    mode: Literal["salon", "solo", "guide"]
    jeton: Jeton
    equipage: Equipage = None
    niveau: Literal["facile", "normal"] | None = Field(None, description="Solo seulement ; normal par défaut.")

    @model_validator(mode="after")
    def niveau_en_solo(self):
        if self.niveau and self.mode != SOLO:
            raise ValueError("niveau : solo seulement")
        return self


class DemandeSiege(Demande):
    jeton: Jeton
    equipage: Equipage = None


class DemandeLancement(Demande):
    jeton: Jeton


class Place(BaseModel):
    code: str = Field(description="Code du salon, 6 caractères.")
    mode: Literal["salon", "solo", "guide"]
    rang: int = Field(description="Rang dans le salon, 0 pour qui l'a créé. Le siège arrive avec le premier état.")
    equipage: str
    lance: bool


class NomEquipage(BaseModel):
    id: str
    fr: str
    en: str


def limiter(requete, sorte):
    """Refuse si cette adresse a épuisé son compte de cette sorte."""
    visiteurs, visiteur = requete.app.state.visiteurs, requete.state.visiteur
    if attente := visiteurs.attente(visiteur, sorte):
        raise Refus("debit", attente=attente)
    return lambda: visiteurs.noter(visiteur, sorte)


def place(salon, rang):
    return Place(
        code=salon.code, mode=salon.mode, rang=rang, equipage=salon.places[rang]["equipage"],
        lance=salon.etat is not None,
    )


@router.get("/equipages", responses={429: refus_possibles()[429]})
def equipages() -> list[NomEquipage]:
    """Noms d'équipage. L'API et la vue n'emploient que `id`."""
    return [NomEquipage(id=i, fr=fr, en=en) for i, (fr, en) in EQUIPAGES.items()]


@router.post("/salons", status_code=201, responses=refus_possibles("panne", "sature"))
async def creer_salon(demande: DemandeSalon, requete: Request) -> Place:
    """Crée un salon, ou lance aussitôt une partie solo ou guidée."""
    limiter(requete, "salon" if demande.mode == SALON else "solo")()
    code, equipage = await requete.app.state.salons.creer(
        demande.mode, demande.jeton, demande.equipage, demande.niveau)
    return Place(code=code, mode=demande.mode, rang=0, equipage=equipage, lance=demande.mode != SALON)


@router.post(
    "/salons/{code}/sieges", status_code=201,
    responses={200: {"model": Place, "description": "Ce jeton avait déjà sa place."}}
    | refus_possibles("inconnu", "complet", "deja_lance", "equipage_pris", "panne", "partie_illisible"),
)
async def prendre_siege(code: str, demande: DemandeSiege, requete: Request, reponse: Response) -> Place:
    """Entre dans un salon. Répéter la demande rend la même place."""
    rater = limiter(requete, "code")
    try:
        async with requete.app.state.salons.ouvrir(code.upper()) as salon:
            rang, nouvelle = await salon.asseoir(demande.jeton, demande.equipage)
            if not nouvelle:
                reponse.status_code = 200
            return place(salon, rang)
    except Refus as refus:
        if refus.code == "inconnu":
            rater()
        raise


@router.post(
    "/salons/{code}/lancement",
    responses=refus_possibles("inconnu", "pas_createur", "trop_peu", "panne", "partie_illisible"),
)
async def lancer(code: str, demande: DemandeLancement, requete: Request) -> Place:
    """Lance la partie, dès deux joueurs. Répéter la demande est sans effet."""
    rater = limiter(requete, "code")
    try:
        async with requete.app.state.salons.ouvrir(code.upper()) as salon:
            return place(salon, await salon.lancer(demande.jeton))
    except Refus as refus:
        if refus.code == "inconnu":
            rater()
        raise


@router.get(
    "/relectures/{identifiant}",
    responses={s: r for s, r in refus_possibles(
        "inconnu", "partie_illisible", "relecture_incoherente", "panne").items()
               if s in (404, 410, 429, 500, 503)},
)
async def relire(identifiant: str, requete: Request, reponse: Response) -> dict:
    """Partie finie, rejouée depuis son journal : départ, puis événements et vue après chaque coup."""
    partie = await requete.app.state.salons.revoir(identifiant)
    # Une partie finie ne change plus ; elle disparaît 30 jours après sa fin.
    reponse.headers["Cache-Control"] = "private, max-age=3600"
    return partie


# --- WebSocket ------------------------------------------------------------------

CHAMPS = {
    "entrer": {"jeton"}, "reprendre": set(), "coup": {"coup_id", "seq", "coup"},
    "apercu": {"ref", "seq", "pose", "trajet"},
}
JETON = re.compile(r"[0-9a-f]{32}")
COUP_ID = re.compile(r"[A-Za-z0-9_-]{1,64}")


def lire_message(texte):
    """Message conforme au contrat, ou None. Le contenu d'un coup est jugé par le moteur."""
    try:
        m = json.loads(texte)
    except (ValueError, RecursionError):
        return None
    if not isinstance(m, dict) or type(m.get("v")) is not int or m["v"] != 1:
        return None
    genre = m.get("type")
    if not isinstance(genre, str) or genre not in CHAMPS or set(m) != CHAMPS[genre] | {"v", "type"}:
        return None
    if any(type(m[c]) is not int for c in ("seq", "ref") if c in m):
        return None
    for champ, forme in (("jeton", JETON), ("coup_id", COUP_ID)):
        if champ in m and not (isinstance(m[champ], str) and forme.fullmatch(m[champ])):
            return None
    return m


def mal_forme():
    return Refus("illegal", motif="mal_forme")


class Connexion:
    """Une page. L'envoi passe par une file : une page lente ne retient jamais la partie."""

    def __init__(self, ws, taille):
        self.ws, self.taille = ws, taille
        self.file = asyncio.Queue()
        self.fermee = False
        self.envoi = asyncio.create_task(self._envoyer())

    async def _envoyer(self):
        with suppress(WebSocketDisconnect, RuntimeError):  # la page est partie
            while isinstance(suivant := await self.file.get(), str):
                await self.ws.send_text(suivant)
            await self.ws.close(*suivant)

    def envoyer(self, message):
        if self.fermee:
            return
        if self.file.qsize() >= self.taille:
            self.fermee = True
            self.envoi.cancel()
            return
        self.file.put_nowait(json.dumps({"v": 1} | message, separators=(",", ":")))

    def refuser(self, refus, **rappel):
        self.envoyer({"type": "refus", "code": refus.code} | refus.details | rappel)

    def fermer(self, code, raison):
        """Ferme après les messages déjà en file."""
        if not self.fermee:
            self.fermee = True
            self.file.put_nowait((code, raison))

    async def lire(self):
        """Prochain message, "" s'il est binaire, None quand la connexion est finie.

        Seule la lecture est interrompue : un coup en cours d'écriture va toujours au bout.
        """
        lecture = asyncio.create_task(self.ws.receive())
        try:
            await asyncio.wait({lecture, self.envoi}, return_when=asyncio.FIRST_COMPLETED)
            if not lecture.done():
                return None
        finally:
            lecture.cancel()
        recu = lecture.result()
        return None if recu["type"] == "websocket.disconnect" else recu.get("text") or ""

    async def finir(self):
        if not self.fermee:
            self.envoi.cancel()
        await asyncio.wait({self.envoi}, timeout=5)
        self.envoi.cancel()


@router.websocket("/salons/{code}/ws")
async def partie(ws: WebSocket, code: str) -> None:
    visiteurs, limites = ws.app.state.visiteurs, ws.app.state.limites
    visiteur = ws.state.visiteur
    await ws.accept()
    connexion = Connexion(ws, limites.file_d_envoi)
    if not visiteurs.connecter(visiteur):
        connexion.refuser(Refus("sature"))
        connexion.fermer(1013, "sature")
        await connexion.finir()
        return
    try:
        await jouer(ws, code.upper(), connexion, visiteur)
    except Refus as refus:
        connexion.refuser(refus)
        connexion.fermer(1013 if refus.code in ("sature", "panne") else 1008, refus.code)
    finally:
        await connexion.finir()
        visiteurs.deconnecter(visiteur)


async def jouer(ws, code, connexion, visiteur):
    salons, limites = ws.app.state.salons, ws.app.state.limites
    try:
        premier = await asyncio.wait_for(connexion.lire(), limites.entree_s)
    except TimeoutError:
        connexion.fermer(1008, "entree")
        return
    if premier is None:
        return
    message = lire_message(premier)
    if message is None or message["type"] != "entrer":
        raise mal_forme()
    try:
        async with salons.ouvrir(code) as salon:
            rang = salon.rang(message["jeton"])
            if rang is None:
                raise Refus("inconnu")
            if not salon.connexions and salons.actives >= limites.parties_actives:
                raise Refus("sature")
            try:
                await salon.entrer(rang, connexion)
                await ecouter(salon, rang, connexion, limites)
            finally:
                await salon.sortir(rang, connexion)
    except Refus as refus:
        if refus.code == "inconnu":  # même réponse pour un code et un jeton inconnus
            ws.app.state.visiteurs.noter(visiteur, "code")
        raise


async def ecouter(salon, rang, connexion, limites):
    messages = Seau(limites.messages_s, limites.messages_rafale)
    apercus = Seau(limites.apercus_s, limites.apercus_rafale)
    ecartes, derniere_ref = 0, None
    while (texte := await connexion.lire()) is not None:
        message = lire_message(texte) or {"type": None}
        genre = message["type"]
        rappel = {c: message[c] for c in ("ref", "coup_id") if c in message}
        if not (apercus if genre == "apercu" else messages).prendre(time.monotonic()):
            ecartes += 1
            if ecartes >= limites.refus_avant_fermeture:
                connexion.fermer(1008, "debit")
                return
            connexion.refuser(Refus("debit"), **rappel)
        elif genre == "apercu":
            if derniere_ref is not None and message["ref"] <= derniere_ref:
                continue
            derniere_ref = message["ref"]
            coup = {"pose": message["pose"], "trajet": message["trajet"]}
            try:
                reponse = salon.apercu(rang, message["seq"], coup)
            except Refus as refus:
                connexion.refuser(refus, **rappel)
            else:
                connexion.envoyer({"type": "apercu", "seq": message["seq"]} | rappel | reponse)
        elif genre == "coup":
            await salon.jouer(rang, connexion, message["coup_id"], message["seq"], message["coup"])
        elif genre == "reprendre":
            await salon.reprendre(rang, connexion)
        else:
            connexion.refuser(mal_forme())
