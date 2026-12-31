import os

from fastapi import FastAPI

from .features import router, snapshot

VERSION = os.environ.get("APP_VERSION", "dev")
app = FastAPI(
    title="skerra", version=VERSION, openapi_url="/api/openapi.json", docs_url=None, redoc_url=None,
    servers=[{"url": "/projects/skerra/"}],
)
app.include_router(router, prefix="/api/v1")


@app.get("/health")
def health() -> dict:
    """Contrat commun : status, version livrée, instantané de données ou null."""
    return {"status": "ok", "version": VERSION, "data": snapshot()}
