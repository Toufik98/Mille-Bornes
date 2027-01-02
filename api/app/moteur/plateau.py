"""Plateau de Rafalune : géométrie, cartes, tuiles et tables précalculées.

Dans tout le moteur, une case est désignée par son rang (0 à 36) dans CASES,
trié par q puis r : comparer deux rangs revient à comparer (q, r).
"""

from functools import lru_cache

RAYON = 3
DIRECTIONS = ((1, 0), (0, 1), (-1, 1), (-1, 0), (0, -1), (1, -1))  # E SE SO O NO NE

CASES = tuple(
    (q, r)
    for q in range(-RAYON, RAYON + 1)
    for r in range(-RAYON, RAYON + 1)
    if abs(q + r) <= RAYON
)
NB_CASES = len(CASES)
RANG = {case: rang for rang, case in enumerate(CASES)}
PORT = RANG[(0, 0)]

# VOISINES[case][direction] : rang de la voisine, ou -1 hors du plateau.
VOISINES = tuple(
    tuple(RANG.get((q + dq, r + dr), -1) for dq, dr in DIRECTIONS) for q, r in CASES
)


def _distance(a, b):
    dq, dr = a[0] - b[0], a[1] - b[1]
    return max(abs(dq), abs(dr), abs(dq + dr))


DISTANCE = tuple(tuple(_distance(a, b) for b in CASES) for a in CASES)

_DEMI_CARTES = {
    1: ((3, 0), (1, 2), (-1, 3), (-2, 2)),
    2: ((2, -1), (0, 2), (3, -3), (2, 1)),
    3: ((1, 1), (3, -1), (0, 3), (-2, 3)),
}
# ILES[carte] : rangs des 8 îles, dans l'ordre (q, r).
ILES = {
    carte: tuple(sorted(RANG[c] for q, r in demi for c in ((q, r), (-q, -r))))
    for carte, demi in _DEMI_CARTES.items()
}


def _numeros(carte):
    numeros = [0] * NB_CASES
    numeros[PORT] = 1
    for numero, ile in enumerate(ILES[carte], start=2):
        numeros[ile] = numero
    return tuple(numeros)


# NUMERO[carte][case] : 0 pour le ciel, 1 pour le Port, 2 à 9 pour les îles.
NUMERO = {carte: _numeros(carte) for carte in ILES}
# LIEU[carte][numéro] : l'inverse (le rang 0 du tuple ne sert pas).
LIEU = {carte: (-1, PORT, *ILES[carte]) for carte in ILES}

# --- Tuiles ---------------------------------------------------------------
# Une tuile posée est un code : 0 rien, 1-6 Brise, 7-12 Fourche, 13 Tourbillon.
TYPES = ("brise", "fourche", "tourbillon")
COMPOSITION = {"brise": 14, "fourche": 8, "tourbillon": 4}
NB_TUILES = sum(COMPOSITION.values())
RIEN = 0
TOURBILLON = 13
INTERDIT = 3


def coder(tuile, direction):
    """Code d'une tuile posée, ou None si le sens n'est pas permis."""
    if not 0 <= direction <= 5:
        return None
    if tuile == "brise":
        return 1 + direction
    if tuile == "fourche":
        return 7 + direction
    return TOURBILLON if direction == 0 else None


def decoder(code):
    """(type, direction) d'une tuile posée."""
    if code == TOURBILLON:
        return "tourbillon", 0
    return ("brise", code - 1) if code <= 6 else ("fourche", code - 7)


def _portees(code):
    if code == TOURBILLON:
        return tuple(range(6))
    if code <= 6:
        return (code - 1,)
    return (code - 7, (code - 6) % 6)


def _cout(code, sortie):
    if code == RIEN:
        return 1
    return min(min((sortie - d) % 6, (d - sortie) % 6) for d in _portees(code))


# COUT[code][direction de sortie] : 0, 1, 2 ou INTERDIT.
COUT = tuple(tuple(_cout(code, sortie) for sortie in range(6)) for code in range(14))
# SORTIES[code][case] : les (direction, voisine, coût) permis.
SORTIES = tuple(
    tuple(
        tuple(
            (d, v, COUT[code][d])
            for d, v in enumerate(VOISINES[case])
            if v >= 0 and COUT[code][d] != INTERDIT
        )
        for case in range(NB_CASES)
    )
    for code in range(14)
)

# --- Liaisons ---------------------------------------------------------------
# Les liaisons d'un joueur sont un entier : un bit par paire de lieux (1 à 9).
PAIRES = tuple((a, b) for a in range(1, 10) for b in range(a + 1, 10))
BIT_PAIRE = [[0] * 10 for _ in range(10)]
for _i, (_a, _b) in enumerate(PAIRES):
    BIT_PAIRE[_a][_b] = BIT_PAIRE[_b][_a] = 1 << _i


@lru_cache(maxsize=65536)
def plus_grand_groupe(liaisons):
    """Nombre de lieux du plus grand groupe relié (0 sans liaison)."""
    if not liaisons:
        return 0
    groupe = list(range(10))
    for i, (a, b) in enumerate(PAIRES):
        if liaisons >> i & 1:
            ancien, nouveau = groupe[b], groupe[a]
            if ancien != nouveau:
                groupe = [nouveau if g == ancien else g for g in groupe]
    return max(groupe.count(g) for g in range(1, 10))
