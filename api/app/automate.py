"""Automate de Rafalune : choisit un coup à partir de la vue publique.

Il ne reçoit jamais l'état complet : ni la graine, ni l'ordre du sac. Le tirage
du niveau Facile lui est fourni à part (moteur.tirage_automate).

Pour chaque pose à 2 cases au plus de son équipage, il compare Conserver et le
trajet le moins cher vers chaque île accessible (Port compris) : 1 950 coups au
plus, puis 180 ripostes au plus pour le niveau Normal.

Le calcul évite les recherches de chemin inutiles : pour une case de pose donnée,
les trajets qui ne la traversent pas sont communs à toutes les tuiles ; seule la
partie du plateau améliorée par la sortie de cette case est recalculée.
"""

from .moteur import chemins
from .moteur.plateau import (
    BIT_PAIRE,
    CASES,
    DISTANCE,
    LIEU,
    NB_CASES,
    NUMERO,
    RANG,
    RIEN,
    SORTIES,
    coder,
    plus_grand_groupe,
)
from .moteur.reglages import PRESENTS

NORMAL = "normal"
FACILE = "facile"
NIVEAUX = (FACILE, NORMAL)

PORTEE_POSE = 2
FINALISTES = 20
TOUS = 1_000_000
POIDS_ECART = 4
POIDS_ENERGIE = 2
POIDS_RIPOSTE = 2
APPROCHE_MAX = 6


class Position:
    """Vue publique mise sous forme d'entiers, du point de vue du joueur actif."""

    def __init__(self, vue, reglages):
        if vue["actif"] is None:
            raise ValueError("la partie est finie")
        self.reglages = reglages
        self.numeros = numeros = NUMERO[vue["carte"]]
        self.lieux = LIEU[vue["carte"]]
        self.siege = vue["actif"]
        self.cases, self.energies, self.points = [], [], []
        self.balises, self.liaisons = [], []
        for j in vue["joueurs"]:
            self.cases.append(RANG[tuple(j["case"])])
            self.energies.append(j["energie"])
            self.points.append(j["score"]["balises"])
            balises = 0
            for case in j["balises"]:
                balises |= 1 << numeros[RANG[tuple(case)]]
            self.balises.append(balises)
            liaisons = 0
            for a, b in j["liaisons"]:
                liaisons |= BIT_PAIRE[numeros[RANG[tuple(a)]]][numeros[RANG[tuple(b)]]]
            self.liaisons.append(liaisons)
        self.tuiles = [RIEN] * NB_CASES
        for t in vue["tuiles"]:
            self.tuiles[RANG[tuple(t["case"])]] = coder(t["tuile"], t["dir"])
        self.offre = vue["offre"]
        self.permises = [RANG[tuple(case)] for case in vue["poses"]]
        nombre = len(self.cases)
        total = reglages.tours_par_joueur * nombre
        self.dernier_tour = vue["numero"] + nombre > total
        self.suivant = None if vue["numero"] == total else (self.siege + 1) % nombre
        self.sorties = chemins.sorties_du_plateau(self.tuiles)
        # entrees[case] : les (voisine, coût) d'où l'on peut y entrer.
        self.entrees = [[] for _ in range(NB_CASES)]
        for case, choix in enumerate(self.sorties):
            for _, voisine, cout in choix:
                self.entrees[voisine].append((case, cout))

    def tuiles_offertes(self):
        """(emplacement, sens, code) à essayer ; les types en double sont omis."""
        vues, resultat = set(), []
        for place, tuile in enumerate(self.offre):
            if tuile is None or tuile in vues:
                continue
            vues.add(tuile)
            for sens in range(1 if tuile == "tourbillon" else 6):
                resultat.append((place, sens, coder(tuile, sens)))
        return resultat

    def total(self, siege):
        return self.points[siege] + self.reglages.points_ile * plus_grand_groupe(
            self.liaisons[siege]
        )

    def effet(self, siege, chaine, balises):
        """Effet des lieux rencontrés, départ compris, avec ces balises en place.

        Rend (points de balises gagnés, balises du joueur, liaisons du joueur,
        points donnés à chaque siège).
        """
        reglages = self.reglages
        miennes, liaisons = balises[siege], self.liaisons[siege]
        gagnes, dons = 0, [0] * len(balises)
        precedent = 0
        decalage = max(0, (chaine.bit_length() - 1) // 4 * 4)
        while decalage >= 0:
            numero = chaine >> decalage & 15
            decalage -= 4
            if not numero:
                continue
            if not miennes >> numero & 1:
                miennes |= 1 << numero
                gagnes += reglages.points_balise
                for s, autres in enumerate(balises):
                    if s != siege and autres >> numero & 1:
                        if reglages.beneficiaire == PRESENTS:
                            dons[s] += reglages.points_presence
                        else:
                            gagnes += reglages.points_presence
            if precedent:
                liaisons |= BIT_PAIRE[precedent][numero]
            precedent = numero
        return gagnes, miennes, liaisons, dons

    def note_de_base(self, chaine, arrivee):
        """(note hors énergie et hors approche, balises du joueur ou None).

        Avec None, l'approche de la prochaine île ne compte pas.
        """
        moi = self.siege
        gagnes, miennes, liaisons, dons = self.effet(moi, chaine, self.balises)
        score = self.points[moi] + gagnes
        score += self.reglages.points_ile * plus_grand_groupe(liaisons)
        adverse = max(
            self.total(s) + dons[s] for s in range(len(self.cases)) if s != moi
        )
        return POIDS_ECART * (score - adverse), None if self.dernier_tour else miennes


class Approches:
    """Coût en énergie jusqu'à l'île sans balise la plus proche, après une pose.

    Le coût est plafonné à APPROCHE_MAX. Pour une case de pose donnée, il est
    partagé en deux : les trajets qui évitent cette case, communs à toutes les
    tuiles, et ceux qui en repartent selon la tuile posée.
    """

    def __init__(self, position, pose):
        self.position, self.pose = position, pose
        self.vers_pose = self._remonter([pose])
        self.couts, self.sorties = {}, {}

    def _remonter(self, sources):
        """Coût depuis chaque case vers la plus proche source, sans quitter la pose."""
        couts = [APPROCHE_MAX] * NB_CASES
        for source in sources:
            couts[source] = 0
        if self.pose not in sources:
            couts[self.pose] = -1  # jamais améliorée, donc jamais quittée
        entrees = self.position.entrees
        paliers = [[] for _ in range(APPROCHE_MAX)]
        paliers[0] = list(sources)
        for cout, palier in enumerate(paliers):
            for case in palier:  # le palier s'allonge pendant la lecture
                if couts[case] != cout:
                    continue
                for voisine, prix in entrees[case]:
                    total = cout + prix
                    if total < couts[voisine]:
                        couts[voisine] = total
                        paliers[total].append(voisine)
        return couts

    def cout(self, depart, balises, code):
        """0 s'il ne reste plus d'île sans balise."""
        couts = self.couts.get(balises)
        if couts is None:
            lieux = self.position.lieux
            iles = [lieux[n] for n in range(2, 10) if not balises >> n & 1]
            couts = self.couts[balises] = self._remonter(iles) if iles else [0] * NB_CASES
        direct = couts[depart]
        par_pose = self.vers_pose[depart]
        if par_pose >= direct:
            return direct
        cle = balises, code
        sortie = self.sorties.get(cle)
        if sortie is None:
            sortie = self.sorties[cle] = min(
                (prix + couts[v] for _, v, prix in SORTIES[code][self.pose]),
                default=APPROCHE_MAX,
            )
        return min(direct, par_pose + sortie)


class Candidat:
    """Un coup étudié ; l'ordre fixe de départage est (rang de pose, cle)."""

    __slots__ = ("chaine", "cle", "note", "pas", "pose", "suite")

    def __init__(self, note, pose, cle, suite, pas, chaine):
        self.note, self.pose, self.cle = note, pose, cle
        self.suite, self.pas, self.chaine = suite, pas, chaine

    def ordre(self):
        return -self.note, self.pose, self.cle


def candidats(position, garder, noter=None, autour=None):
    """Les `garder` meilleurs coups, et le nombre de coups notés.

    noter(chaine, arrivee) : voir Position.note_de_base, la note par défaut.
    autour : case autour de laquelle poser (par défaut celle de l'équipage).
    La pose d'un candidat est le triplet (emplacement, case, sens).
    """
    noter = noter or position.note_de_base
    moi = position.siege
    depart, energie = position.cases[moi], position.energies[moi]
    reglages, numeros = position.reglages, position.numeros
    poids = 0 if position.dernier_tour else POIDS_ENERGIE
    autour = depart if autour is None else autour
    miennes = position.balises[moi]
    nouvelles = [64 if n and not miennes >> n & 1 else 0 for n in numeros]
    limite = chemins.borne(energie)
    cibles = [c for c in position.lieux[1:] if c != depart]
    offertes = position.tuiles_offertes()
    sorties = position.sorties
    memo = {}

    fixe_conserver, tenues = noter(numeros[depart], depart)
    fixe_conserver += poids * min(reglages.energie_max, energie + reglages.gain_conserver)

    def chercher(tetes, chaines):
        """(cible, note sans l'approche, balises) de chaque île accessible."""
        trouves = []
        for cible in cibles:
            tete = tetes[cible]
            if tete < limite:
                chaine = chaines[cible]
                connue = memo.get(chaine)
                if connue is None:
                    connue = memo[chaine] = noter(chaine, cible)
                note, balises = connue
                cout = (tete >> 6) + 8 >> 4
                trouves.append((cible, note + poids * (energie - cout), balises))
        return trouves

    # Première passe : toutes les notes. Un lot = une pose.
    lots, comptes = [], {}
    distances = DISTANCE[autour]
    etudes = 0
    for case in position.permises:
        if distances[case] > PORTEE_POSE:
            continue
        ancienne = sorties[case]
        sorties[case] = ()  # la case de pose devient un cul-de-sac
        base = chemins.plus_courts(depart, sorties, numeros, nouvelles, limite)
        tetes, suites, chaines = base
        atteinte = tetes[case] < limite
        trouves = chercher(tetes, chaines)
        approche = Approches(position, case).cout
        for place, sens, code in offertes:
            resultat = base
            if atteinte:
                sorties[case] = SORTIES[code][case]
                resultat = tetes[:], suites[:], chaines[:]
                chemins.etendre(
                    *resultat, [tetes[case] << 6 | case], sorties, numeros, nouvelles, limite
                )
                trouves = chercher(resultat[0], resultat[2])
            conserver = fixe_conserver
            if tenues is not None:
                conserver -= approche(depart, tenues, code)
            notes = [
                (note if balises is None else note - approche(cible, balises, code), cible)
                for cible, note, balises in trouves
            ]
            notes.sort(reverse=True)
            etudes += 1 + len(notes)
            comptes[conserver] = comptes.get(conserver, 0) + 1
            for note, _ in notes:
                comptes[note] = comptes.get(note, 0) + 1
            lots.append(((place, case, sens), conserver, notes, resultat))
        sorties[case] = ancienne

    # Seconde passe : seuls les coups au-dessus du seuil sont détaillés.
    seuil, cumul = 0, 0
    for seuil in sorted(comptes, reverse=True):
        cumul += comptes[seuil]
        if cumul >= garder:
            break
    retenus = []
    for pose, conserver, notes, (tetes, suites, chaines) in lots:
        if conserver >= seuil:
            retenus.append(Candidat(conserver, pose, 0, 0, 0, numeros[depart]))
        for note, cible in notes:
            if note < seuil:
                break
            pas = tetes[cible] & 63
            suite = suites[cible]
            cle = chemins.cle_suite(suite, pas)
            retenus.append(Candidat(note, pose, cle, suite, pas, chaines[cible]))
    retenus.sort(key=Candidat.ordre)
    return retenus[:garder], etudes


def riposte(position, candidat, memo):
    """Meilleur gain de score du joueur suivant s'il se déplaçait sans poser.

    Rend (gain, nombre de trajets notés). memo : trajets déjà cherchés par pose.
    """
    suivant = position.suivant
    if suivant is None:
        return 0, 0
    trajets = memo.get(candidat.pose)
    if trajets is None:
        place, case, sens = candidat.pose
        sorties, numeros = position.sorties, position.numeros
        ancienne = sorties[case]
        sorties[case] = SORTIES[coder(position.offre[place], sens)][case]
        siennes = position.balises[suivant]
        nouvelles = [64 if n and not siennes >> n & 1 else 0 for n in numeros]
        depart = position.cases[suivant]
        limite = chemins.borne(position.energies[suivant])
        tetes, _, chaines = chemins.plus_courts(depart, sorties, numeros, nouvelles, limite)
        sorties[case] = ancienne
        trajets = memo[candidat.pose] = [
            chaines[c] for c in position.lieux[1:] if c != depart and tetes[c] < limite
        ]
    balises = position.balises
    if position.reglages.beneficiaire != PRESENTS:
        # Son gain dépend alors des balises que je viens de poser.
        balises = balises[:]
        balises[position.siege] = position.effet(position.siege, candidat.chaine, balises)[1]
    meilleur = 0
    avant = plus_grand_groupe(position.liaisons[suivant])
    for chaine in trajets:
        cle = chaine, balises[position.siege]
        gain = memo.get(cle)
        if gain is None:
            gagnes, _, liaisons, _ = position.effet(suivant, chaine, balises)
            gain = memo[cle] = gagnes + position.reglages.points_ile * (
                plus_grand_groupe(liaisons) - avant
            )
        meilleur = max(meilleur, gain)
    return meilleur, len(trajets)


def en_coup(position, candidat):
    place, case, sens = candidat.pose
    trajet = chemins.cases_du_trajet(
        position.cases[position.siege], candidat.suite, candidat.pas
    )
    return {
        "pose": {"place": place, "dir": sens, "case": list(CASES[case])},
        "trajet": [list(CASES[c]) for c in trajet],
    }


def analyser(vue, reglages, niveau=NORMAL, tirage=0):
    """(coup, coups notés, ripostes notées) : voir choisir."""
    if niveau not in NIVEAUX:
        raise ValueError("niveau inconnu")
    position = Position(vue, reglages)
    if niveau == FACILE:
        rangs, etudes = candidats(position, TOUS)
        # Trois trajets différents : sinon, une fois sur deux, les trois meilleurs
        # coups ne diffèrent que par la pose, et Facile joue comme Normal.
        trajets = {}
        for candidat in rangs:
            trajets.setdefault((candidat.pas, candidat.suite), candidat)
            if len(trajets) == 3:
                break
        meilleurs = list(trajets.values())
        return en_coup(position, meilleurs[tirage % len(meilleurs)]), etudes, 0
    finalistes, etudes = candidats(position, FINALISTES)
    memo, ripostes = {}, 0
    choix, meilleure = None, None
    for candidat in finalistes:  # déjà dans l'ordre fixe, à note égale
        gain, notees = riposte(position, candidat, memo)
        ripostes += notees
        cle = (POIDS_RIPOSTE * gain - candidat.note, candidat.pose, candidat.cle)
        if meilleure is None or cle < meilleure:
            choix, meilleure = candidat, cle
    return en_coup(position, choix), etudes, ripostes


def choisir(vue, reglages, niveau=NORMAL, tirage=0):
    """Coup de l'automate pour le joueur actif, au format du contrat.

    tirage : entier fourni par moteur.tirage_automate, utile au seul Facile.
    """
    return analyser(vue, reglages, niveau, tirage)[0]
