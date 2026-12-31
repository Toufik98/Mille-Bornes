"""Réglages d'une partie : tout ce que la simulation peut faire varier."""

from dataclasses import asdict, dataclass

from .plateau import NB_TUILES

PRESENTS = "presents"
ARRIVANT = "arrivant"
TOURS = {2: 12, 3: 8, 4: 6}


@dataclass(frozen=True, slots=True)
class Reglages:
    """Nombres de la partie, inscrits dans son état et dans son empreinte."""

    tours_par_joueur: int
    energies: tuple = (3, 3, 3, 3)  # énergie de départ, selon la place
    energie_max: int = 6
    gain_conserver: int = 2
    points_balise: int = 3
    points_presence: int = 1
    points_ile: int = 2
    # Qui reçoit points_presence quand une balise rejoint celles d'autres
    # joueurs : chacun de ceux qui étaient là, ou l'arrivant (une fois par
    # balise déjà présente, soit le même total distribué).
    beneficiaire: str = PRESENTS

    def __post_init__(self):
        object.__setattr__(self, "energies", tuple(self.energies))
        nombres = (
            self.tours_par_joueur, *self.energies, self.energie_max, self.gain_conserver,
            self.points_balise, self.points_presence, self.points_ile,
        )
        if any(type(n) is not int or n < 0 for n in nombres):
            raise ValueError("les réglages sont des entiers positifs ou nuls")
        if self.tours_par_joueur < 1:
            raise ValueError("au moins un tour par joueur")
        if any(e > self.energie_max for e in self.energies):
            raise ValueError("énergie de départ au-dessus du maximum")
        if self.beneficiaire not in (PRESENTS, ARRIVANT):
            raise ValueError("bénéficiaire inconnu")

    def verifier(self, nb_joueurs):
        """Refuse un réglage injouable avec ce nombre de joueurs."""
        if len(self.energies) < nb_joueurs:
            raise ValueError("une énergie de départ par place est nécessaire")
        if self.tours_par_joueur * nb_joueurs > NB_TUILES:
            raise ValueError("plus de tours que de tuiles")

    def en_dict(self):
        return {**asdict(self), "energies": list(self.energies)}


def reglages_par_defaut(nb_joueurs):
    return Reglages(tours_par_joueur=TOURS[nb_joueurs])
