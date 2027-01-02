"""Aides communes aux essais du moteur."""

from random import Random

from app.moteur import appliquer, nouvelle, poses
from app.moteur.plateau import (
    CASES,
    COMPOSITION,
    COUT,
    DIRECTIONS,
    INTERDIT,
    RANG,
    TYPES,
)

EQUIPAGES = ("Alizé", "Bora", "Cierzo", "Mistral")


def graine(n):
    return f"{n:032x}"


def sac_commencant_par(*tuiles):
    """Sac complet et valable, dont les premières tuiles sont imposées."""
    reste = [t for t in TYPES for _ in range(COMPOSITION[t])]
    for tuile in tuiles:
        reste.remove(tuile)
    return [*tuiles, *reste]


def coup(place, sens, case, *trajet):
    return {
        "pose": {"place": place, "dir": sens, "case": list(case)},
        "trajet": [list(c) for c in trajet],
    }


def partie_carte_1(*tuiles, **options):
    return nouvelle(
        graine(1), EQUIPAGES[:2], carte=1, ordre=(0, 1),
        sac=sac_commencant_par(*(tuiles or ("brise",) * 6)), **options,
    )


def pas_permis(tuiles, case, energie, vues):
    """Pas permis, écrits sans les tables de recherche du moteur."""
    q, r = CASES[case]
    for d, (dq, dr) in enumerate(DIRECTIONS):
        vers = RANG.get((q + dq, r + dr))
        if vers is None or vers in vues:
            continue
        cout = COUT[tuiles[case]][d]
        if cout != INTERDIT and cout <= energie:
            yield d, vers, cout


def tous_les_trajets(tuiles, depart, energie):
    """Tous les trajets permis : (cases, directions, coût)."""
    pile = [((), (), 0, depart)]
    while pile:
        cases, sens, cout, case = pile.pop()
        if cases:
            yield cases, sens, cout
        for d, vers, prix in pas_permis(tuiles, case, energie - cout, {depart, *cases}):
            pile.append(((*cases, vers), (*sens, d), cout + prix, vers))


def coup_au_hasard(etat, hasard):
    """Coup permis, tiré par un générateur local à l'essai."""
    place = hasard.choice([p for p, t in enumerate(etat.offre) if t])
    sens = 0 if etat.offre[place] == "tourbillon" else hasard.randrange(6)
    case = hasard.choice(poses(etat))
    essai = coup(place, sens, case)
    if hasard.random() < 0.35:
        return essai
    tuiles = appliquer(etat, essai)[0].tuiles
    joueur = etat.joueurs[etat.actif]
    ici, energie, trajet = joueur.case, joueur.energie, []
    while hasard.random() < 0.8:
        choix = list(pas_permis(tuiles, ici, energie, {joueur.case, *trajet}))
        if not choix:
            break
        _, ici, prix = hasard.choice(choix)
        energie -= prix
        trajet.append(ici)
    return coup(place, sens, case, *(CASES[c] for c in trajet))


def partie_au_hasard(n, tours=None):
    """Joue une partie au hasard : (état initial, journal, états successifs)."""
    hasard = Random(n)
    etat = nouvelle(graine(n), EQUIPAGES[: 2 + n % 3])
    depart, journal, etats = etat, [], [etat]
    while etat.gagnants is None and (tours is None or etat.joues < tours):
        journal.append(coup_au_hasard(etat, hasard))
        etat = appliquer(etat, journal[-1])[0]
        etats.append(etat)
    return depart, journal, etats
