"""Règles de Rafalune : état d'une partie et fonctions du contrat.

Module pur : ni horloge, ni réseau, ni hasard global, ni nombre à virgule.
Un état n'est jamais modifié : `appliquer` en rend un nouveau.
Le siège d'un joueur est sa place dans l'ordre de jeu (0 joue en premier).
"""

import json
from dataclasses import dataclass, replace
from hashlib import sha256

from . import chemins
from .plateau import (
    BIT_PAIRE,
    CASES,
    COMPOSITION,
    COUT,
    DISTANCE,
    ILES,
    INTERDIT,
    LIEU,
    NB_CASES,
    NB_TUILES,
    NUMERO,
    PORT,
    RANG,
    RIEN,
    TYPES,
    VOISINES,
    coder,
    decoder,
    plus_grand_groupe,
)
from .reglages import PRESENTS, Reglages, reglages_par_defaut

VERSION = 2  # 2 : tirages séparés par usage

# Motifs du contrat.
TUILE_ABSENTE = "tuile_absente"
CASE_INTERDITE = "case_interdite"
NON_VOISINE = "non_voisine"
DEJA_PASSEE = "deja_passee"
SENS_INTERDIT = "sens_interdit"
ENERGIE = "energie"
# Motifs ajoutés, pour des coups que la page ne propose jamais.
DIR_INVALIDE = "dir_invalide"
MAL_FORME = "mal_forme"
FINI = "fini"


class CoupRefuse(ValueError):
    """Coup contraire aux règles ; l'état de la partie n'a pas changé."""

    def __init__(self, motif):
        super().__init__(motif)
        self.motif = motif


@dataclass(frozen=True, slots=True)
class Joueur:
    equipage: str
    energie: int
    automate: bool = False
    case: int = PORT
    balises: int = 1 << 1  # un bit par numéro de lieu ; le Port est le numéro 1
    points: int = 0        # points de balises
    liaisons: int = 0      # un bit par paire de lieux


@dataclass(frozen=True, slots=True)
class Etat:
    """État complet, secrets compris (graine, sac ordonné) : ne jamais l'envoyer."""

    reglages: Reglages
    graine: str
    carte: int
    ordre: tuple       # ordre[siège] : rang du joueur dans la liste reçue
    joueurs: tuple
    sac: tuple         # la prochaine tuile tirée est la première
    offre: tuple       # trois types de tuile, ou None
    tuiles: tuple      # code de la tuile posée, par case
    derniere_pose: int = -1
    joues: int = 0
    gagnants: tuple | None = None

    @property
    def total(self):
        return self.reglages.tours_par_joueur * len(self.joueurs)

    @property
    def actif(self):
        return None if self.gagnants is not None else self.joues % len(self.joueurs)


# --- Tirages ----------------------------------------------------------------

def tirage(graine, usage, compteur, taille):
    """Entier de 0 à taille - 1 tiré de SHA-256(graine, usage, compteur).

    usage : "carte", "ordre", "sac" ou "automate". Imposer l'un des tirages ne
    change donc pas les autres.
    """
    source = f"{graine}:{usage}:{compteur}".encode()
    return int.from_bytes(sha256(source).digest(), "big") % taille


def _melanger(elements, graine, usage):
    """Mélange de Fisher-Yates."""
    elements = list(elements)
    for i in range(len(elements) - 1, 0, -1):
        j = tirage(graine, usage, i, i + 1)
        elements[i], elements[j] = elements[j], elements[i]
    return tuple(elements)


def tirage_automate(etat):
    """Tirage à part donné à l'automate : il ne reçoit jamais la graine."""
    return tirage(etat.graine, "automate", etat.joues, 1 << 32)


# --- Création ---------------------------------------------------------------

def nouvelle(graine, equipages, reglages=None, *, carte=None, ordre=None, sac=None):
    """Crée une partie de 2 à 4 équipages.

    carte, ordre (rangs dans equipages) et sac (types, premier tiré en tête)
    peuvent être imposés : réservé au guide et aux essais.
    """
    nombre = len(equipages)
    if not 2 <= nombre <= 4 or len(set(equipages)) != nombre:
        raise ValueError("2 à 4 équipages différents")
    if not isinstance(graine, str) or not graine:
        raise ValueError("la graine est un texte non vide")
    reglages = reglages or reglages_par_defaut(nombre)
    reglages.verifier(nombre)

    if carte is None:
        carte = 1 + tirage(graine, "carte", 0, len(ILES))
    elif carte not in ILES:
        raise ValueError("carte inconnue")
    if ordre is None:
        ordre = _melanger(range(nombre), graine, "ordre")
    elif sorted(ordre) != list(range(nombre)):
        raise ValueError("ordre incomplet")
    if sac is None:
        sac = _melanger((t for t in TYPES for _ in range(COMPOSITION[t])), graine, "sac")
    elif sorted(sac) != sorted(t for t in TYPES for _ in range(COMPOSITION[t])):
        raise ValueError(f"le sac imposé doit contenir les {NB_TUILES} tuiles du jeu")

    joueurs = tuple(
        Joueur(equipage=equipages[rang], energie=reglages.energies[place])
        for place, rang in enumerate(ordre)
    )
    return Etat(
        reglages=reglages, graine=graine, carte=carte, ordre=tuple(ordre), joueurs=joueurs,
        sac=tuple(sac[3:]), offre=tuple(sac[:3]), tuiles=(RIEN,) * NB_CASES,
    )


def confier(etat, siege, automate):
    """Rend l'état où ce siège est tenu, ou non, par l'automate."""
    joueurs = list(etat.joueurs)
    joueurs[siege] = replace(joueurs[siege], automate=bool(automate))
    return replace(etat, joueurs=tuple(joueurs))


# --- Lecture ----------------------------------------------------------------

def _score(joueur, reglages):
    liaisons = reglages.points_ile * plus_grand_groupe(joueur.liaisons)
    return {"balises": joueur.points, "liaisons": liaisons, "total": joueur.points + liaisons}


def _case(rang):
    return list(CASES[rang])


def _rangs_poses(etat):
    if etat.gagnants is not None:
        return []
    occupees = {j.case for j in etat.joueurs}
    numeros = NUMERO[etat.carte]
    return [
        c for c in range(NB_CASES)
        if not numeros[c] and c not in occupees and c != etat.derniere_pose
    ]


def poses(etat):
    """Cases où le joueur actif peut poser, triées par q puis r."""
    return [_case(c) for c in _rangs_poses(etat)]


def vue(etat):
    """Tout ce qui est public, identique pour tous les joueurs."""
    lieux = LIEU[etat.carte]
    joueurs = []
    for j in etat.joueurs:
        joueurs.append({
            "equipage": j.equipage,
            "automate": j.automate,
            "case": _case(j.case),
            "energie": j.energie,
            "balises": [_case(lieux[n]) for n in range(1, 10) if j.balises >> n & 1],
            "liaisons": [
                [_case(lieux[a]), _case(lieux[b])]
                for a in range(1, 10) for b in range(a + 1, 10)
                if j.liaisons & BIT_PAIRE[a][b]
            ],
            "score": _score(j, etat.reglages),
        })
    tuiles = []
    for c, code in enumerate(etat.tuiles):
        if code:
            tuile, direction = decoder(code)
            tuiles.append({"case": _case(c), "tuile": tuile, "dir": direction})
    fin = None
    if etat.gagnants is not None:
        fin = {"gagnants": list(etat.gagnants), "graine": etat.graine}
    return {
        "numero": min(etat.joues + 1, etat.total),
        "actif": etat.actif,
        "carte": etat.carte,
        "iles": [_case(c) for c in ILES[etat.carte]],
        "tuiles": tuiles,
        "offre": list(etat.offre),
        "sac": {t: etat.sac.count(t) for t in TYPES},
        "poses": poses(etat),
        "joueurs": joueurs,
        "fin": fin,
    }


def empreinte(etat):
    """SHA-256 de l'état complet. Dépend de la graine : secrète avant la fin.

    Qui tient un siège (personne ou automate) n'est pas une règle du jeu et
    n'entre pas dans l'empreinte.
    """
    contenu = [
        VERSION, etat.reglages.en_dict(), etat.graine, etat.carte, etat.ordre,
        [
            [j.equipage, j.energie, j.case, j.balises, j.points, j.liaisons]
            for j in etat.joueurs
        ],
        etat.sac, etat.offre, etat.tuiles, etat.derniere_pose, etat.joues, etat.gagnants,
    ]
    texte = json.dumps(contenu, sort_keys=True, separators=(",", ":"), ensure_ascii=True)
    return sha256(texte.encode()).hexdigest()


# --- Coups ------------------------------------------------------------------

def _lire_case(valeur):
    if (
        not isinstance(valeur, (list, tuple)) or len(valeur) != 2
        or any(type(n) is not int for n in valeur)
    ):
        raise CoupRefuse(MAL_FORME)
    return RANG.get(tuple(valeur), -1)


def _lire_coup(coup):
    if not isinstance(coup, dict) or set(coup) != {"pose", "trajet"}:
        raise CoupRefuse(MAL_FORME)
    pose, trajet = coup["pose"], coup["trajet"]
    if not isinstance(pose, dict) or set(pose) != {"place", "dir", "case"}:
        raise CoupRefuse(MAL_FORME)
    if type(pose["place"]) is not int or type(pose["dir"]) is not int:
        raise CoupRefuse(MAL_FORME)
    if not isinstance(trajet, (list, tuple)) or len(trajet) > NB_CASES:
        raise CoupRefuse(MAL_FORME)
    return pose["place"], pose["dir"], _lire_case(pose["case"]), [_lire_case(c) for c in trajet]


def _poser(etat, place, direction, case):
    """Vérifie la pose ; rend (code de la tuile, tuiles après la pose)."""
    if not 0 <= place <= 2 or etat.offre[place] is None:
        raise CoupRefuse(TUILE_ABSENTE)
    code = coder(etat.offre[place], direction)
    if code is None:
        raise CoupRefuse(DIR_INVALIDE)
    if case not in _rangs_poses(etat):
        raise CoupRefuse(CASE_INTERDITE)
    return code, etat.tuiles[:case] + (code,) + etat.tuiles[case + 1:]


def _suivre(joueur, tuiles, trajet):
    """Vérifie le trajet ; rend la liste des (départ, arrivée, coût)."""
    pas = []
    case, reste, vues = joueur.case, joueur.energie, {joueur.case}
    for vers in trajet:
        if vers < 0 or vers not in VOISINES[case]:
            raise CoupRefuse(NON_VOISINE)
        if vers in vues:
            raise CoupRefuse(DEJA_PASSEE)
        cout = COUT[tuiles[case]][VOISINES[case].index(vers)]
        if cout == INTERDIT:
            raise CoupRefuse(SENS_INTERDIT)
        if cout > reste:
            raise CoupRefuse(ENERGIE)
        reste -= cout
        vues.add(vers)
        pas.append((case, vers, cout))
        case = vers
    return pas


def _engager(etat, siege, pas):
    """Effets d'un trajet déjà vérifié : (joueurs, événements)."""
    reglages, numeros, lieux = etat.reglages, NUMERO[etat.carte], LIEU[etat.carte]
    joueurs = list(etat.joueurs)
    moi = joueurs[siege]
    evenements = []
    precedent = numeros[moi.case]
    for de, vers, cout in pas:
        moi = replace(moi, case=vers, energie=moi.energie - cout)
        evenements.append({
            "type": "pas", "siege": siege, "de": _case(de), "vers": _case(vers),
            "cout": cout, "energie": moi.energie,
        })
        numero = numeros[vers]
        if not numero:
            continue
        if not moi.balises >> numero & 1:
            presents = [
                s for s, j in enumerate(joueurs) if s != siege and j.balises >> numero & 1
            ]
            gagne, bonus = reglages.points_balise, reglages.points_presence
            if reglages.beneficiaire != PRESENTS:
                gagne += bonus * len(presents)
                presents = []
            moi = replace(moi, balises=moi.balises | 1 << numero, points=moi.points + gagne)
            evenements.append(
                {"type": "balise", "siege": siege, "case": _case(vers), "points": gagne}
            )
            for s in presents:
                joueurs[s] = replace(joueurs[s], points=joueurs[s].points + bonus)
                evenements.append(
                    {"type": "balise", "siege": s, "case": _case(vers), "points": bonus}
                )
        if precedent and not moi.liaisons & BIT_PAIRE[precedent][numero]:
            moi = replace(moi, liaisons=moi.liaisons | BIT_PAIRE[precedent][numero])
            evenements.append({
                "type": "liaison", "siege": siege,
                "a": _case(lieux[precedent]), "b": _case(vers),
            })
        precedent = numero
    joueurs[siege] = moi
    return tuple(joueurs), evenements


def _gagnants(joueurs, reglages):
    def rang(j):
        return _score(j, reglages)["total"], j.balises.bit_count(), j.energie

    meilleur = max(map(rang, joueurs))
    return tuple(s for s, j in enumerate(joueurs) if rang(j) == meilleur)


def appliquer(etat, coup):
    """Joue le coup du joueur actif : (nouvel état, événements).

    Lève CoupRefuse, avec son motif, si le coup est contraire aux règles.
    """
    if etat.gagnants is not None:
        raise CoupRefuse(FINI)
    place, direction, case, trajet = _lire_coup(coup)
    _, tuiles = _poser(etat, place, direction, case)
    siege = etat.actif
    moi = etat.joueurs[siege]
    pas = _suivre(moi, tuiles, trajet)

    remplacee = None
    if etat.tuiles[case]:
        ancienne, ancien_sens = decoder(etat.tuiles[case])
        remplacee = {"tuile": ancienne, "dir": ancien_sens}
    evenements = [{
        "type": "tuile_posee", "case": _case(case), "tuile": etat.offre[place],
        "dir": direction, "remplacee": remplacee,
    }]
    if pas:
        joueurs, suite = _engager(etat, siege, pas)
        evenements += suite
        for s, (avant, apres) in enumerate(zip(etat.joueurs, joueurs)):
            score = _score(apres, etat.reglages)
            if score != _score(avant, etat.reglages):
                evenements.append({"type": "score", "siege": s, "score": score})
    else:
        energie = min(etat.reglages.energie_max, moi.energie + etat.reglages.gain_conserver)
        evenements.append({
            "type": "conserve", "siege": siege, "gain": energie - moi.energie,
            "energie": energie,
        })
        joueurs = tuple(
            replace(j, energie=energie) if s == siege else j
            for s, j in enumerate(etat.joueurs)
        )

    offre = list(etat.offre)
    offre[place] = etat.sac[0] if etat.sac else None
    evenements.append({"type": "offre", "place": place, "tuile": offre[place]})
    joues = etat.joues + 1
    gagnants = _gagnants(joueurs, etat.reglages) if joues == etat.total else None
    suivant = replace(
        etat, joueurs=joueurs, sac=etat.sac[1:], offre=tuple(offre), tuiles=tuiles,
        derniere_pose=case, joues=joues, gagnants=gagnants,
    )
    if gagnants is None:
        evenements.append({"type": "tour", "numero": joues + 1, "siege": suivant.actif})
    else:
        evenements.append({"type": "fin", "gagnants": list(gagnants), "graine": etat.graine})
    return suivant, evenements


def apercu(etat, coup):
    """Suites possibles d'un coup en préparation, sans rien jouer.

    `voisines` : prochains pas permis. `atteignables` : toutes les cases que
    l'on peut encore rejoindre, avec le trajet le moins cher depuis le bout du
    trajet déjà choisi. `score` : celui du joueur s'il s'arrêtait là.
    """
    if etat.gagnants is not None:
        raise CoupRefuse(FINI)
    place, direction, case, trajet = _lire_coup(coup)
    _, tuiles = _poser(etat, place, direction, case)
    siege = etat.actif
    pas = _suivre(etat.joueurs[siege], tuiles, trajet)
    moi = _engager(etat, siege, pas)[0][siege]

    vues = {etat.joueurs[siege].case, *trajet}
    sorties = [
        tuple(s for s in choix if s[1] not in vues)
        for choix in chemins.sorties_du_plateau(tuiles)
    ]
    numeros = NUMERO[etat.carte]
    nouvelles = [64 if n and not moi.balises >> n & 1 else 0 for n in numeros]
    tetes, suites, _ = chemins.plus_courts(
        moi.case, sorties, numeros, nouvelles, chemins.borne(moi.energie)
    )
    return {
        "cout": sum(cout for _, _, cout in pas),
        "reste": moi.energie,
        "score": _score(moi, etat.reglages),
        "voisines": [
            {"case": _case(v), "cout": cout}
            for _, v, cout in sorties[moi.case] if cout <= moi.energie
        ],
        "atteignables": [
            {
                "case": _case(c),
                "cout": chemins.cout_de(tetes[c]),
                "par": [
                    _case(p)
                    for p in chemins.cases_du_trajet(moi.case, suites[c], tetes[c] & 63)
                ],
            }
            for c in range(NB_CASES) if c != moi.case and tetes[c] < chemins.INFINI
        ],
    }


def coup_par_defaut(etat):
    """Coup joué à la place d'un absent : pose sans effet proche, puis Conserver."""
    if etat.gagnants is not None:
        raise CoupRefuse(FINI)
    place = next(p for p, tuile in enumerate(etat.offre) if tuile is not None)
    permises = _rangs_poses(etat)
    # Avec les réglages retenus il reste toujours une case vide ; sinon, on remplace.
    candidates = [c for c in permises if not etat.tuiles[c]] or permises
    equipages = [j.case for j in etat.joueurs]
    case = max(candidates, key=lambda c: (min(DISTANCE[c][e] for e in equipages), -c))
    return {"pose": {"place": place, "dir": 0, "case": _case(case)}, "trajet": []}
