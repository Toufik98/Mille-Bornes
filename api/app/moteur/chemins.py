"""Trajets les moins chers, avec un départage entièrement déterminé.

Ordre : coût, puis plus d'îles nouvelles, puis moins de pas, puis plus petite
suite de directions. Les trois premiers critères tiennent dans un entier, la
« tête » : (16 x coût - îles nouvelles) x 64 + pas.

L'île nouvelle est comptée en la quittant, pas en y entrant. Quitter une île
coûte toujours 1 : chaque pas augmente donc la tête, la recherche de Dijkstra
est exacte et un trajet optimal ne repasse jamais par une case. À l'arrivée,
l'oubli de l'île finale est le même pour tous les trajets vers elle.
"""

from heapq import heappop, heappush

from .plateau import NB_CASES, SORTIES, VOISINES

INFINI = 1 << 60
UNS = tuple(sum(1 << 3 * i for i in range(pas)) for pas in range(NB_CASES + 1))
LARGEUR = 3 * NB_CASES


def borne(energie):
    """Plus petite tête qui dépasse cette énergie."""
    return (16 * energie + 1) * 64


def cout_de(tete):
    return ((tete >> 6) + 8) >> 4


def cle_suite(suite, pas):
    """Clé entière rangeant les suites de directions dans l'ordre du dictionnaire."""
    return (suite + UNS[pas]) << (LARGEUR - 3 * pas)


def directions(suite, pas):
    return [suite >> 3 * i & 7 for i in range(pas - 1, -1, -1)]


def cases_du_trajet(depart, suite, pas):
    trajet = []
    for d in directions(suite, pas):
        depart = VOISINES[depart][d]
        trajet.append(depart)
    return trajet


def sorties_du_plateau(tuiles):
    """Pour chaque case, les pas permis avec les tuiles posées."""
    return [SORTIES[code][case] for case, code in enumerate(tuiles)]


def etendre(tetes, suites, chaines, tas, sorties, numeros, nouvelles, limite):
    """Propage les cases du tas ; modifie tetes, suites et chaines sur place.

    chaines[case] : lieux rencontrés, un chiffre hexadécimal par lieu.
    nouvelles[case] : 64 pour une île encore sans balise du joueur, sinon 0.
    """
    while tas:
        element = heappop(tas)
        case = element & 63
        tete = element >> 6
        if tete != tetes[case]:
            continue
        tete += 1 - nouvelles[case]
        suite = suites[case] << 3
        chaine = chaines[case]
        for d, voisine, cout in sorties[case]:
            t = tete + (cout << 10)
            actuelle = tetes[voisine]
            if t < limite and (
                t < actuelle or (t == actuelle and suite + d < suites[voisine])
            ):
                tetes[voisine] = t
                suites[voisine] = suite + d
                numero = numeros[voisine]
                chaines[voisine] = chaine << 4 | numero if numero else chaine
                heappush(tas, t << 6 | voisine)


def plus_courts(depart, sorties, numeros, nouvelles, limite):
    """Meilleurs trajets depuis une case : (tetes, suites, chaines)."""
    tetes = [INFINI] * NB_CASES
    suites = [0] * NB_CASES
    chaines = [0] * NB_CASES
    tetes[depart] = 0
    chaines[depart] = numeros[depart]
    etendre(tetes, suites, chaines, [depart], sorties, numeros, nouvelles, limite)
    return tetes, suites, chaines


def compter_trajets(tuiles, depart, energie, plafond=1_000_000):
    """Nombre de trajets permis (au moins un pas), arrêté au plafond."""
    sorties = sorties_du_plateau(tuiles)
    total = 0
    pile = [(depart, energie, 1 << depart)]
    while pile:
        case, reste, vues = pile.pop()
        for _, voisine, cout in sorties[case]:
            if cout <= reste and not vues >> voisine & 1:
                total += 1
                if total >= plafond:
                    return plafond
                pile.append((voisine, reste - cout, vues | 1 << voisine))
    return total
