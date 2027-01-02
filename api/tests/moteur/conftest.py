"""Rend `app` importable quel que soit le dossier d'où pytest est lancé."""

import sys
from pathlib import Path

RACINE_API = str(Path(__file__).resolve().parents[2])
if RACINE_API not in sys.path:
    sys.path.insert(0, RACINE_API)
