"""Salons et parties en cours.

Un verrou par salon. Un coup est appliqué sur une copie de l'état, écrit au journal, puis
seulement mis en mémoire et diffusé. Le journal fait foi : après une écriture ratée, le salon
est relu. Un salon n'est en mémoire que tant que quelqu'un s'en sert.
"""
import asyncio
import json
import logging
import random
import secrets
import sqlite3
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from hashlib import sha256

from .automate import FACILE, NORMAL, choisir
from .journal import AUTOMATE, DEFAUT, JOUEUR, Journal
from .moteur import (
    CoupRefuse,
    apercu,
    appliquer,
    confier,
    coup_par_defaut,
    empreinte,
    nouvelle,
    reglages_par_defaut,
    tirage_automate,
    vue,
)
from .relecture import REGLES, ReglesChangees, RelectureIncoherente, rejouer, revoir

logger = logging.getLogger("rafalune")

SALON, SOLO, GUIDE = "salon", "solo", "guide"
PLACES = 4
# Sans 0, 1, I, L ni O, faciles à confondre.
ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"
LONGUEUR_CODE = 6

EQUIPAGES = {
    "albatros": ("Albatros", "Albatross"),
    "cormoran": ("Cormoran", "Cormorant"),
    "courlis": ("Courlis", "Curlew"),
    "faucon": ("Faucon", "Falcon"),
    "goeland": ("Goéland", "Gull"),
    "grue": ("Grue", "Crane"),
    "heron": ("Héron", "Heron"),
    "hirondelle": ("Hirondelle", "Swallow"),
    "macareux": ("Macareux", "Puffin"),
    "martinet": ("Martinet", "Swift"),
    "petrel": ("Pétrel", "Petrel"),
    "sterne": ("Sterne", "Tern"),
}

# Partie guidée de JEU-regles.md. Jamais lue dans une requête : le visiteur ne choisit que « guide ».
SCENARIO = {
    "carte": 1,
    "ordre": [0, 1],
    "sac": ["brise", "fourche", "tourbillon"] + ["brise"] * 7 + [
        "brise", "fourche", "brise", "tourbillon", "fourche", "brise", "fourche", "brise",
        "tourbillon", "fourche", "brise", "fourche", "fourche", "brise", "tourbillon", "fourche",
    ],
}
COUPS_DU_GUIDE = {
    1: {"pose": {"place": 0, "dir": 5, "case": [1, -1]}, "trajet": [[1, -1], [2, -2]]},
    3: {"pose": {"place": 0, "dir": 1, "case": [2, -1]}, "trajet": [[2, -1], [2, 0], [3, 0]]},
}


class Refus(Exception):
    """Demande refusée. `code` est stable ; `details` complète la réponse."""

    def __init__(self, code, **details):
        super().__init__(code)
        self.code, self.details = code, details


def chiffrer(jeton):
    return sha256(jeton.encode()).hexdigest()


def _lancement(nombre, *, automates=(), scenario=None):
    return {
        "graine": secrets.token_hex(16), "reglages": reglages_par_defaut(nombre).en_dict(),
        "scenario": scenario, "regles": REGLES, "relecture": secrets.token_urlsafe(16),
        "automates": automates,
    }


def siege_du_rang(lancement, equipages, rang):
    """Siège que l'ordre de jeu, tiré par le moteur, donnera à ce rang."""
    etat = nouvelle(lancement["graine"], equipages, **(lancement["scenario"] or {}))
    return etat.ordre.index(rang)


class Salon:
    def __init__(self, salons, dossier):
        self.salons, self.limites, self.journal = salons, salons.limites, salons.journal
        self.verrou = asyncio.Lock()
        self.usages = 0
        self.connexions = {}   # rang -> Connexion
        self._minuterie = None
        self._fin_du_tour = None
        self._preparation = 0  # change dès qu'un coup préparé n'est plus attendu
        self._charger(dossier)

    def _charger(self, dossier):
        fiche = dossier.salon
        self.id, self.code, self.mode = fiche["id"], fiche["code"], fiche["mode"]
        self.niveau, self.relecture = fiche["niveau"], fiche["relecture"]
        self.places = dossier.sieges
        self.etat = rejouer(dossier) if fiche["lance_le"] is not None else None
        # Coups déjà acceptés, pour reconnaître une répétition.
        self.acceptes = {
            (c["siege"], c["coup_id"]): (c["seq"], c["coup"]) for c in dossier.coups if c["coup_id"]
        }
        self.absences = {}
        # Un coup de la personne, ou tout changement de main, remet le compte à zéro.
        depuis = {}
        for c in dossier.controles:
            depuis[c["siege"]] = c["seq"]
        for c in dossier.coups:
            if c["origine"] == DEFAUT and c["seq"] >= depuis.get(c["siege"], 0):
                self.absences[c["siege"]] = self.absences.get(c["siege"], 0) + 1
            elif c["origine"] == JOUEUR:
                self.absences[c["siege"]] = 0

    # --- Lecture ------------------------------------------------------------

    def rang(self, jeton):
        cherche = chiffrer(jeton)
        return next((p["rang"] for p in self.places if p["jeton"] == cherche), None)

    def siege(self, rang):
        return self.etat.ordre.index(rang)

    @property
    def finie(self):
        return self.etat is not None and self.etat.gagnants is not None

    def libres(self):
        pris = {p["equipage"] for p in self.places}
        return [e for e in EQUIPAGES if e not in pris]

    # --- Messages -----------------------------------------------------------

    def _message_salon(self, rang):
        return {
            "type": "salon", "code": self.code, "mode": self.mode, "niveau": self.niveau,
            "rang": rang, "createur": 0, "lance": self.etat is not None,
            "places": [
                {"rang": p["rang"], "equipage": p["equipage"],
                 "present": p["jeton"] is None or p["rang"] in self.connexions}
                for p in self.places
            ],
        }

    def _message_etat(self, origine=None, evenements=()):
        etat = self.etat
        reste = None
        if self._fin_du_tour is not None:
            reste = max(0, round((self._fin_du_tour - time.monotonic()) * 1000))
        return {
            "type": "etat", "seq": etat.joues,
            "regles": {"version": REGLES, **etat.reglages.en_dict()},
            "origine": origine, "evenements": list(evenements), "vue": vue(etat),
            "presents": [
                self.places[rang]["jeton"] is None or rang in self.connexions for rang in etat.ordre
            ],
            "echeance": reste,
            "relecture": self.relecture if self.finie else None,
        }

    def _diffuser_salon(self):
        for rang, connexion in list(self.connexions.items()):
            connexion.envoyer(self._message_salon(rang))

    def _diffuser(self, origine=None, evenements=()):
        message = self._message_etat(origine, evenements)
        for rang, connexion in list(self.connexions.items()):
            connexion.envoyer(message | {"siege": self.siege(rang)})

    def _montrer_etat(self, rang, connexion):
        connexion.envoyer(self._message_etat() | {"siege": self.siege(rang)})

    # --- Journal ------------------------------------------------------------

    async def _ecrire(self, operation, *arguments, **options):
        """Écrit au journal. En cas d'échec, reprend ce que la base contient vraiment."""
        try:
            await self.journal.faire(lambda: operation(self.id, *arguments, **options))
        except sqlite3.Error as erreur:
            logger.error("écriture impossible : %s", erreur)
            try:
                dossier = await self.journal.faire(self.journal.lire, self.code)
            except sqlite3.Error:
                dossier = None
            if dossier:
                avant = self.etat and self.etat.joues
                self._charger(dossier)
                if self.etat is not None and self.etat.joues != avant:
                    # L'erreur est venue après la validation : le coup est bien au journal.
                    self._relancer_le_tour()
                    self._diffuser()
            raise Refus("panne") from erreur

    # --- Salon --------------------------------------------------------------

    async def asseoir(self, jeton, equipage):
        """Rend (rang, place nouvelle)."""
        async with self.verrou:
            rang = self.rang(jeton)
            if rang is not None:
                return rang, False
            if self.etat is not None or self.mode != SALON:
                raise Refus("deja_lance")
            if len(self.places) >= PLACES:
                raise Refus("complet")
            libres = self.libres()
            if equipage is not None and equipage not in libres:
                raise Refus("equipage_pris", libres=libres)
            place = {
                "rang": len(self.places), "equipage": equipage or random.choice(libres),
                "jeton": chiffrer(jeton),
            }
            await self._ecrire(
                self.journal.asseoir, place["rang"], place["equipage"], place["jeton"])
            self.places.append(place)
            self._diffuser_salon()
            return place["rang"], True

    async def lancer(self, jeton):
        async with self.verrou:
            rang = self.rang(jeton)
            if rang is None:
                raise Refus("inconnu")
            if rang != 0:
                raise Refus("pas_createur")
            if self.etat is None:
                if len(self.places) < 2:
                    raise Refus("trop_peu")
                await self._ecrire(self.journal.lancer, _lancement(len(self.places)))
                try:
                    self._charger(await self.journal.faire(self.journal.lire, self.code))
                except sqlite3.Error as erreur:
                    raise Refus("panne") from erreur
                self._relancer_le_tour()
                self._diffuser_salon()
                self._diffuser()
            return rang

    async def entrer(self, rang, connexion):
        async with self.verrou:
            ancienne, figee = self.connexions.get(rang), not self.connexions
            self.connexions[rang] = connexion
            if ancienne:
                ancienne.fermer(4001, "remplacee")
            if self.etat is None:
                self._diffuser_salon()
                return
            connexion.envoyer(self._message_salon(rang))
            await self._rendre_la_place(rang)
            if figee:
                self._relancer_le_tour()
            self._diffuser()

    async def sortir(self, rang, connexion):
        async with self.verrou:
            if self.connexions.get(rang) is not connexion:
                return  # une autre page a déjà pris la suite
            del self.connexions[rang]
            if not self.connexions:
                self._arreter_le_tour()
                try:
                    await self._ecrire(self.journal.quitter)
                except Refus:
                    logger.error("heure de départ non notée")
            elif self.etat is None:
                self._diffuser_salon()
            else:
                self._diffuser()

    async def _rendre_la_place(self, rang):
        """Vrai si l'automate tenait la place de cette personne."""
        siege = self.siege(rang)
        if self.finie or not self.etat.joueurs[siege].automate:
            return False
        try:
            await self._ecrire(self.journal.controler, self.etat.joues, siege, False)
        except Refus:
            return False  # la page peut renvoyer « reprendre »
        self.etat = confier(self.etat, siege, False)
        self.absences[siege] = 0
        if self.etat.actif == siege:
            self._relancer_le_tour()
        return True

    async def reprendre(self, rang, connexion):
        async with self.verrou:
            if self.etat is None:
                connexion.envoyer(self._message_salon(rang))
            elif await self._rendre_la_place(rang):
                self._diffuser()
            else:
                self._montrer_etat(rang, connexion)

    # --- Coups --------------------------------------------------------------

    def _verifier_le_tour(self, rang, seq):
        if self.etat is None:
            raise Refus("hors_tour")
        if self.finie:
            raise Refus("fini")
        if seq != self.etat.joues:
            raise Refus("perime")
        if self.siege(rang) != self.etat.actif:
            raise Refus("hors_tour")

    def apercu(self, rang, seq, coup):
        self._verifier_le_tour(rang, seq)
        try:
            return apercu(self.etat, coup)
        except CoupRefuse as refus:
            raise Refus("illegal", motif=refus.motif) from refus

    async def jouer(self, rang, connexion, coup_id, seq, coup):
        async with self.verrou:
            try:
                await self._jouer(rang, connexion, coup_id, seq, coup)
            except Refus as refus:
                # Sous le verrou, pour que l'état joint ne passe pas après un plus récent.
                connexion.refuser(refus, coup_id=coup_id)
                if refus.code in ("perime", "hors_tour", "fini") and self.etat is not None:
                    self._montrer_etat(rang, connexion)

    async def _jouer(self, rang, connexion, coup_id, seq, coup):
        if self.etat is not None:
            ancien = self.acceptes.get((self.siege(rang), coup_id))
            if ancien is not None:
                if ancien != (seq, self._texte(coup)):
                    raise Refus("id_reutilise")
                self._montrer_etat(rang, connexion)
                return
        self._verifier_le_tour(rang, seq)
        if await self._rendre_la_place(rang):
            self._diffuser()
        await self._inscrire(coup, JOUEUR, coup_id)

    @staticmethod
    def _texte(coup):
        return json.dumps(coup, sort_keys=True, separators=(",", ":"))

    async def _inscrire(self, coup, origine, coup_id=None):
        """Copie, transaction, état en mémoire, diffusion. À appeler sous le verrou."""
        siege, seq = self.etat.actif, self.etat.joues
        try:
            suivant, evenements = appliquer(self.etat, coup)
        except CoupRefuse as refus:
            raise Refus("illegal", motif=refus.motif) from refus
        absences = self.absences.get(siege, 0) + 1 if origine == DEFAUT else 0
        confie = absences >= self.limites.absences
        if confie:
            suivant = confier(suivant, siege, True)
        finie = suivant.gagnants is not None
        texte = self._texte(coup)
        await self._ecrire(
            self.journal.jouer, seq, siege, origine, coup_id, texte,
            confier=confie, empreinte=empreinte(suivant) if finie else None,
        )
        # Plus aucune attente d'ici la diffusion : personne ne voit un état à moitié changé.
        self.etat = suivant
        self.absences[siege] = 0 if confie else absences
        if coup_id is not None:
            self.acceptes[siege, coup_id] = (seq, texte)
        self._relancer_le_tour()
        self._diffuser(origine, evenements)

    # --- Tour : délai, coup par défaut, automate -------------------------------

    def _arreter_le_tour(self):
        if self._minuterie:
            self._minuterie.cancel()
        self._minuterie = self._fin_du_tour = None
        self._preparation += 1

    def _relancer_le_tour(self):
        """Prépare la suite du tour qui commence, ou qui reprend après une partie figée."""
        self._arreter_le_tour()
        if self.etat is None or self.finie or not self.connexions:
            return
        if self.etat.joueurs[self.etat.actif].automate:
            self.salons.suivre(self._tour_de_l_automate(self._preparation))
        elif self.mode == SALON:
            self._fin_du_tour = time.monotonic() + self.limites.tour_s
            self._attendre(self.limites.tour_s, self._delai_depasse)

    def _attendre(self, delai, suite):
        preparation = self._preparation
        self._minuterie = asyncio.get_running_loop().call_later(
            delai, lambda: self.salons.suivre(suite(preparation)))

    async def _delai_depasse(self, preparation):
        async with self.salons.garder(self), self.verrou:
            if preparation == self._preparation:
                await self._jouer_seul(coup_par_defaut(self.etat), DEFAUT, self._delai_depasse)

    async def _tour_de_l_automate(self, preparation):
        async with self.salons.garder(self):
            if preparation != self._preparation:
                return
            # L'état est immuable : le calcul se fait hors du verrou.
            coup = await self.salons.calculer(self._choisir, self.etat)
            async with self.verrou:
                # Coup joué, place rendue ou partie figée pendant le calcul : ce coup est périmé.
                if preparation == self._preparation:
                    await self._jouer_seul(coup, AUTOMATE, self._tour_de_l_automate)

    async def _jouer_seul(self, coup, origine, recommencer):
        """Coup du serveur ; si l'écriture échoue, nouvel essai un peu plus tard."""
        preparation = self._preparation
        try:
            await self._inscrire(coup, origine)
        except Refus:
            if preparation == self._preparation:
                self._attendre(self.limites.nouvel_essai_s, recommencer)

    def _choisir(self, etat):
        """Coup de l'automate. Il ne reçoit que la vue publique et un tirage à part."""
        prevu = COUPS_DU_GUIDE.get(etat.joues) if self.mode == GUIDE else None
        if prevu:
            try:
                appliquer(etat, prevu)
            except CoupRefuse:
                pass  # la personne a joué autre chose que la leçon
            else:
                return prevu
        try:
            coup = choisir(vue(etat), etat.reglages, self.niveau or NORMAL, tirage_automate(etat))
            appliquer(etat, coup)
        except Exception:
            logger.exception("automate en échec, coup par défaut")
            return coup_par_defaut(etat)
        return coup


class Salons:
    """Les salons ouverts, et ce qu'ils partagent."""

    def __init__(self, dossier, limites):
        self.limites = limites
        self.journal = Journal(dossier, limites.attente_base_ms)
        self._ouverts = {}
        self._chargement = asyncio.Lock()
        self._taches = set()
        # Un seul calcul d'automate ou de relecture à la fois, hors de la boucle principale.
        self._calcul = ThreadPoolExecutor(1, thread_name_prefix="calcul")

    async def demarrer(self):
        await self.journal.faire(self.journal.ouvrir)
        await self.nettoyer()

    async def arreter(self):
        for salon in self._ouverts.values():
            salon._arreter_le_tour()
        taches = list(self._taches)
        for tache in taches:
            tache.cancel()
        await asyncio.gather(*taches, return_exceptions=True)
        self._calcul.shutdown(wait=False, cancel_futures=True)
        await self.journal.fermer()

    def suivre(self, coroutine):
        """Lance une tâche de fond et en garde la référence jusqu'à sa fin."""
        tache = asyncio.get_running_loop().create_task(coroutine)
        self._taches.add(tache)
        tache.add_done_callback(self._terminer)

    def _terminer(self, tache):
        self._taches.discard(tache)
        if not tache.cancelled() and tache.exception():
            logger.error("tâche de fond en échec", exc_info=tache.exception())

    async def calculer(self, fonction, *arguments):
        return await asyncio.get_running_loop().run_in_executor(self._calcul, fonction, *arguments)

    async def nettoyer(self):
        async with self._chargement:
            return await self.journal.faire(self.journal.nettoyer, set(self._ouverts), self.limites)

    async def essayer_de_nettoyer(self):
        try:
            await self.nettoyer()
        except sqlite3.Error as erreur:
            logger.error("nettoyage remis à plus tard : %s", erreur)

    @property
    def actives(self):
        return sum(1 for salon in self._ouverts.values() if salon.connexions)

    @asynccontextmanager
    async def garder(self, salon):
        """Le salon reste en mémoire tant qu'une page, une requête ou un calcul s'en sert."""
        salon.usages += 1
        try:
            yield salon
        finally:
            salon.usages -= 1
            if not salon.usages:
                salon._arreter_le_tour()
                if self._ouverts.get(salon.code) is salon:
                    del self._ouverts[salon.code]

    @asynccontextmanager
    async def ouvrir(self, code):
        async with self._chargement:
            salon = self._ouverts.get(code)
            if salon is None:
                try:
                    dossier = await self.journal.faire(self.journal.lire, code)
                except sqlite3.Error as erreur:
                    raise Refus("panne") from erreur
                if dossier is None:
                    raise Refus("inconnu")
                try:
                    salon = Salon(self, dossier)
                except RelectureIncoherente as erreur:
                    logger.error("partie %s illisible : %s", dossier.salon["id"], erreur)
                    raise Refus("partie_illisible") from erreur
                self._ouverts[code] = salon
            garde = self.garder(salon)
            await garde.__aenter__()
        try:
            yield salon
        finally:
            await garde.__aexit__(None, None, None)

    async def creer(self, mode, jeton, equipage, niveau):
        """Rend (code, équipage). Le créateur a toujours le rang 0."""
        if self.actives >= self.limites.parties_actives:
            raise Refus("sature")
        equipage = equipage or random.choice(list(EQUIPAGES))
        sieges, lancement = [(equipage, chiffrer(jeton))], None
        if mode != SALON:
            niveau = FACILE if mode == GUIDE else niveau or NORMAL
            sieges.append((random.choice([e for e in EQUIPAGES if e != equipage]), None))
            lancement = _lancement(2, scenario=SCENARIO if mode == GUIDE else None)
            lancement["automates"] = [siege_du_rang(lancement, [s[0] for s in sieges], 1)]
        try:
            if await self.journal.faire(self.journal.nombre) >= self.limites.parties_conservees:
                raise Refus("sature")
            while True:
                code = "".join(secrets.choice(ALPHABET) for _ in range(LONGUEUR_CODE))
                try:
                    await self.journal.faire(
                        self.journal.creer, code, mode, niveau, sieges, lancement)
                except sqlite3.IntegrityError:
                    continue  # code déjà pris
                return code, equipage
        except sqlite3.Error as erreur:
            logger.error("création impossible : %s", erreur)
            raise Refus("panne") from erreur

    async def revoir(self, relecture):
        try:
            dossier = await self.journal.faire(self.journal.lire_finie, relecture)
        except sqlite3.Error as erreur:
            raise Refus("panne") from erreur
        if dossier is None:
            raise Refus("inconnu")
        try:
            return await self.calculer(revoir, dossier, self.limites.finie_s)
        except ReglesChangees as erreur:
            raise Refus("partie_illisible") from erreur
        except RelectureIncoherente as erreur:
            logger.error("relecture de la partie %s : %s", dossier.salon["id"], erreur)
            raise Refus("relecture_incoherente") from erreur
