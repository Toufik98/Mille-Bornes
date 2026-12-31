"""Nombres du serveur, débits et adresse du visiteur.

L'adresse n'est jamais écrite : elle sert à calculer une clé, avec un secret tiré au
démarrage, et seule cette clé reste en mémoire.
"""
import ipaddress
import secrets
import time
from collections import deque
from dataclasses import dataclass, field
from hashlib import blake2b

HEURE, JOUR = 3600, 86_400
# D'où peut venir Caddy : les réseaux Docker et le poste. `is_private` serait plus large.
RESEAUX_INTERNES = [ipaddress.ip_network(r) for r in (
    "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "127.0.0.0/8", "fc00::/7", "::1/128",
)]


@dataclass(frozen=True, slots=True)
class Limites:
    # Tour
    tour_s: float = 60
    absences: int = 3
    # Messages d'une connexion
    message_octets: int = 4096
    entree_s: float = 5
    messages_s: float = 5
    messages_rafale: int = 20
    apercus_s: float = 10
    apercus_rafale: int = 30
    refus_avant_fermeture: int = 100
    file_d_envoi: int = 64
    # Par adresse
    requetes_s: float = 5
    requetes_rafale: int = 40
    salons_par_heure: int = 10
    solos_par_heure: int = 60
    codes_rates: int = 20
    codes_rates_s: float = 600
    connexions_par_adresse: int = 20
    # Tout le serveur
    connexions: int = 800
    parties_actives: int = 200
    parties_conservees: int = 10_000
    # Durées de garde
    attente_s: int = 1800
    abandon_s: int = JOUR
    finie_s: int = 30 * JOUR
    nettoyage_s: float = 600
    # Base
    attente_base_ms: int = 5000
    nouvel_essai_s: float = 5


class Seau:
    """Seau à jetons : `rafale` d'un coup, puis `debit` par seconde."""

    __slots__ = ("debit", "rafale", "reste", "vu")

    def __init__(self, debit, rafale):
        self.debit, self.rafale, self.reste, self.vu = debit, rafale, rafale, None

    def prendre(self, maintenant):
        if self.vu is not None:
            self.reste = min(self.rafale, self.reste + (maintenant - self.vu) * self.debit)
        self.vu = maintenant
        if self.reste < 1:
            return False
        self.reste -= 1
        return True


@dataclass(slots=True)
class Visiteur:
    requetes: Seau
    connexions: int = 0
    vu: float = 0
    # Instants des dernières actions comptées, par sorte.
    faits: dict = field(default_factory=dict)


class Visiteurs:
    def __init__(self, limites):
        self.limites = limites
        self.connexions = 0
        self._cle = secrets.token_bytes(32)
        self._connus = {}
        self._fenetres = {
            "salon": (limites.salons_par_heure, HEURE),
            "solo": (limites.solos_par_heure, HEURE),
            "code": (limites.codes_rates, limites.codes_rates_s),
        }

    @staticmethod
    def adresse(pair, transmis):
        """Adresse à compter, d'après la connexion et ses en-têtes X-Forwarded-For.

        L'en-tête n'est lu que si la connexion vient d'un réseau privé : c'est le cas de
        Caddy, sur le réseau Docker. Caddy remplace l'en-tête reçu par l'adresse qu'il voit ;
        seule la dernière valeur est lue, car ce qui précède vient du visiteur.
        """
        try:
            lue = ipaddress.ip_address(pair)
        except ValueError:
            return "inconnue"
        if transmis and any(lue in reseau for reseau in RESEAUX_INTERNES):
            try:
                lue = ipaddress.ip_address(transmis[-1].rpartition(",")[2].strip())
            except ValueError:
                pass
        if lue.version == 6:
            if lue.ipv4_mapped:
                return str(lue.ipv4_mapped)
            # Un abonné reçoit au moins un /64 : le compter comme un seul visiteur.
            return str(ipaddress.ip_network((int(lue), 64), strict=False).network_address)
        return str(lue)

    def reconnaitre(self, scope):
        """Visiteur d'une requête ou d'une connexion ASGI."""
        transmis = [v.decode("latin-1") for n, v in scope["headers"] if n == b"x-forwarded-for"]
        adresse = self.adresse((scope.get("client") or ("",))[0], transmis)
        cle = blake2b(adresse.encode(), key=self._cle, digest_size=16).digest()
        visiteur = self._connus.get(cle)
        if visiteur is None:
            seau = Seau(self.limites.requetes_s, self.limites.requetes_rafale)
            visiteur = self._connus[cle] = Visiteur(seau)
        visiteur.vu = time.monotonic()
        return visiteur

    def attente(self, visiteur, sorte):
        """Secondes à attendre avant que cette action soit de nouveau permise, ou 0."""
        nombre, duree = self._fenetres[sorte]
        faits = visiteur.faits.get(sorte, ())
        maintenant = time.monotonic()
        while faits and faits[0] <= maintenant - duree:
            faits.popleft()
        return 0 if len(faits) < nombre else faits[0] + duree - maintenant

    def noter(self, visiteur, sorte):
        nombre, _ = self._fenetres[sorte]
        visiteur.faits.setdefault(sorte, deque(maxlen=nombre)).append(time.monotonic())

    def connecter(self, visiteur):
        if (
            self.connexions >= self.limites.connexions
            or visiteur.connexions >= self.limites.connexions_par_adresse
        ):
            return False
        self.connexions += 1
        visiteur.connexions += 1
        return True

    def deconnecter(self, visiteur):
        self.connexions -= 1
        visiteur.connexions -= 1

    def oublier(self):
        """Retire les visiteurs sans connexion ni action récente."""
        avant = time.monotonic() - max(duree for _, duree in self._fenetres.values())
        self._connus = {c: v for c, v in self._connus.items() if v.connexions or v.vu > avant}
