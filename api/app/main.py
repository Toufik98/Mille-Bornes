import asyncio
import math
import os
import time
from contextlib import asynccontextmanager
from pathlib import Path
from urllib.parse import urlsplit

import uvicorn
from fastapi import FastAPI
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

from .features import STATUTS, router, snapshot
from .limites import Limites, Visiteurs
from .salons import Refus, Salons

VERSION = os.environ.get("APP_VERSION", "dev")

# Options du serveur, les mêmes dans l'image et dans les essais.
OPTIONS = {
    "host": "0.0.0.0", "port": 8000, "workers": 1, "timeout_graceful_shutdown": 5,
    # uvicorn écrit sinon l'adresse et le chemin de chaque connexion WebSocket, même sans
    # journal d'accès : l'adresse du visiteur et le code du salon n'ont rien à y faire.
    "access_log": False, "log_level": "warning",
    # L'en-tête de Caddy est lu dans limites.py.
    "proxy_headers": False,
    "ws_max_size": Limites().message_octets,
    # La compression garderait plusieurs dizaines de Ko par connexion.
    "ws_per_message_deflate": False,
}


def erreur(code, details=None):
    details = dict(details or {})
    entetes = {"Cache-Control": "no-store"}
    if attente := details.pop("attente", None):
        entetes["Retry-After"] = str(math.ceil(attente))
    statut, message = STATUTS[code]
    return JSONResponse({"detail": {"code": code, "message": message} | details}, statut, entetes)


class Entree:
    """Contrôles communs, avant toute route : origine, débit par adresse, taille du corps."""

    def __init__(self, app, visiteurs, limites):
        self.app, self.visiteurs, self.limites = app, visiteurs, limites

    @staticmethod
    def meme_origine(scope):
        """Un navigateur envoie toujours Origin en WebSocket et en POST ; un script peut l'omettre."""
        entetes = dict(scope["headers"])
        origine = entetes.get(b"origin")
        if origine is None:
            return True
        return urlsplit(origine.decode("latin-1")).netloc == entetes.get(b"host", b"").decode("latin-1")

    async def __call__(self, scope, receive, send):
        if scope["type"] == "lifespan" or scope["path"] == "/health":
            await self.app(scope, receive, send)
            return
        ws = scope["type"] == "websocket"
        visiteur = self.visiteurs.reconnaitre(scope)
        refus = None
        if not self.meme_origine(scope):
            refus = erreur("origine")
        elif not visiteur.requetes.prendre(time.monotonic()):
            refus = erreur("debit", {"attente": 1})
        if refus:
            if ws:
                await receive()
                await send({"type": "websocket.close", "code": 1008})  # avant l'accord : HTTP 403
            else:
                await refus(scope, receive, send)
            return
        scope.setdefault("state", {})["visiteur"] = visiteur
        if ws:
            await self.app(scope, receive, send)
            return
        lus = 0

        async def lire():
            nonlocal lus
            message = await receive()
            lus += len(message.get("body", b""))
            if lus > self.limites.message_octets:
                raise HTTPException(413)
            return message

        async def envoyer(message):
            if message["type"] == "http.response.start" and not any(
                nom.lower() == b"cache-control" for nom, _ in message["headers"]
            ):
                message["headers"] = [*message["headers"], (b"cache-control", b"no-store")]
            await send(message)

        await self.app(scope, lire, envoyer)


def creer(dossier: Path, limites: Limites | None = None) -> FastAPI:
    limites = limites or Limites()
    salons, visiteurs = Salons(dossier, limites), Visiteurs(limites)

    async def nettoyer():
        while True:
            await asyncio.sleep(limites.nettoyage_s)
            visiteurs.oublier()
            await salons.essayer_de_nettoyer()

    @asynccontextmanager
    async def vie(app):
        await salons.demarrer()
        menage = asyncio.create_task(nettoyer())
        yield
        menage.cancel()
        await salons.arreter()

    app = FastAPI(
        title="rafalune", version=VERSION, openapi_url="/api/openapi.json", docs_url=None, redoc_url=None,
        servers=[{"url": "/projects/rafalune/"}], lifespan=vie,
        description="La partie se joue par WebSocket, sur /api/v1/salons/{code}/ws : voir docs/api.md.",
    )
    app.state.salons, app.state.visiteurs, app.state.limites = salons, visiteurs, limites
    app.include_router(router, prefix="/api/v1")
    app.add_middleware(Entree, visiteurs=visiteurs, limites=limites)

    @app.get("/health")
    def health() -> dict:
        """Contrat commun : status, version livrée, instantané de données ou null."""
        return {"status": "ok", "version": VERSION, "data": snapshot()}

    @app.exception_handler(Refus)
    async def refuser(requete, refus):
        return erreur(refus.code, refus.details)

    @app.exception_handler(RequestValidationError)
    async def invalider(requete, defaut):
        # Seulement le nom des champs : le contenu reçu peut être un jeton.
        champs = {".".join(map(str, e["loc"][1:])) or "corps" for e in defaut.errors()}
        return erreur("invalide", {"champs": sorted(champs)})

    @app.exception_handler(HTTPException)
    async def http(requete, defaut):
        codes = {404: "chemin_inconnu", 405: "methode_refusee", 413: "trop_gros"}
        return erreur(codes.get(defaut.status_code, "invalide"))

    return app


app = creer(Path(os.environ.get("DATA_DIR", "/data")))

if __name__ == "__main__":
    uvicorn.run(app, **OPTIONS)
