"""Rejoue une partie à partir du journal : au redémarrage et pour revoir une partie finie."""
import json

from .moteur import CoupRefuse, Reglages, appliquer, confier, empreinte, nouvelle, vue
from .moteur.partie import VERSION as REGLES


class RelectureIncoherente(Exception):
    """Le journal ne redonne pas la partie : il ne faut ni la montrer ni la continuer."""


class ReglesChangees(RelectureIncoherente):
    """Partie jouée avec une autre version des règles : ce serveur ne sait plus la rejouer."""


def rejouer(dossier, etape=None):
    """État final du journal. `etape(etat, evenements, coup)` est appelée au départ et à chaque coup."""
    salon = dossier.salon
    if salon["regles"] != REGLES:
        raise ReglesChangees(f"règles {salon['regles']}, ce serveur connaît {REGLES}")
    try:
        etat = nouvelle(
            salon["graine"], [s["equipage"] for s in dossier.sieges],
            Reglages(**json.loads(salon["reglages"])), **json.loads(salon["scenario"] or "{}"),
        )
        controles = list(dossier.controles)

        def tenir(etat):
            while controles and controles[0]["seq"] <= etat.joues:
                c = controles.pop(0)
                etat = confier(etat, c["siege"], c["automate"])
            return etat

        etat = tenir(etat)
        if etape:
            etape(etat, [], None)
        for coup in dossier.coups:
            if (coup["seq"], coup["siege"]) != (etat.joues, etat.actif):
                raise RelectureIncoherente(f"coup {coup['seq']} : pas à sa place")
            etat, evenements = appliquer(etat, json.loads(coup["coup"]))
            etat = tenir(etat)
            if etape:
                etape(etat, evenements, coup)
    except (CoupRefuse, ValueError, TypeError, IndexError) as erreur:
        raise RelectureIncoherente("le moteur refuse le journal") from erreur
    if salon["fini_le"] is not None and empreinte(etat) != salon["empreinte"]:
        raise RelectureIncoherente("l'empreinte finale n'est pas celle du journal")
    return etat


def revoir(dossier, garde_s):
    """Partie finie, étape par étape, pour la page."""
    etapes = []

    def etape(etat, evenements, coup):
        etapes.append({
            "seq": etat.joues, "origine": coup and coup["origine"],
            "coup": coup and json.loads(coup["coup"]), "evenements": evenements, "vue": vue(etat),
        })

    etat = rejouer(dossier, etape)
    depart, *suite = etapes
    return {
        "id": dossier.salon["relecture"], "mode": dossier.salon["mode"],
        "regles": {"version": REGLES, **etat.reglages.en_dict()},
        "graine": etat.graine, "empreinte": empreinte(etat),
        "finie_le": dossier.salon["fini_le"], "expire_le": dossier.salon["fini_le"] + garde_s,
        "depart": depart["vue"], "etapes": suite,
    }
