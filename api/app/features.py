"""Salon partagé, gardé en mémoire : un seul processus, perdu au redémarrage."""
from fastapi import APIRouter, WebSocket, WebSocketDisconnect

MAX_CLIENTS = 100
MAX_LENGTH = 200
router = APIRouter()
clients: set[WebSocket] = set()


def snapshot() -> dict | None:
    return None


async def broadcast(message: dict) -> None:
    for client in list(clients):
        try:
            await client.send_json(message)
        except (RuntimeError, WebSocketDisconnect):
            clients.discard(client)


@router.websocket("/ws")
async def room(socket: WebSocket) -> None:
    await socket.accept()
    if len(clients) >= MAX_CLIENTS:
        await socket.close(1013)
        return
    clients.add(socket)
    try:
        await broadcast({"presents": len(clients)})
        while True:
            await broadcast({"texte": (await socket.receive_text())[:MAX_LENGTH]})
    except WebSocketDisconnect:
        pass
    finally:
        clients.discard(socket)
        await broadcast({"presents": len(clients)})
