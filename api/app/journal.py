"""Journal des parties : SQLite, une seule connexion, un seul fil.

WAL et synchronous=FULL : chaque validation attend que le journal soit sur le disque, ce qui
protège d'une coupure de courant. En WAL, NORMAL ne le ferait qu'au point de contrôle
(https://www.sqlite.org/pragma.html#pragma_synchronous).
"""
import asyncio
import json
import sqlite3
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from dataclasses import dataclass, field

FICHIER = "rafalune.sqlite3"
VERSION = 1
JOUEUR, DEFAUT, AUTOMATE = "joueur", "defaut", "automate"

TABLES = """
CREATE TABLE IF NOT EXISTS salons (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  mode TEXT NOT NULL CHECK (mode IN ('salon', 'solo', 'guide')),
  niveau TEXT,                -- de l'automate, en solo
  cree_le INTEGER NOT NULL,
  vu_le INTEGER NOT NULL,     -- dernière activité d'une personne
  -- Écrits au lancement
  lance_le INTEGER,
  graine TEXT,                -- secrète jusqu'à la fin
  reglages TEXT,
  scenario TEXT,              -- carte, ordre et sac imposés, pour le guide
  regles INTEGER,             -- version des règles du moteur
  relecture TEXT UNIQUE,
  -- Écrits avec le dernier coup
  fini_le INTEGER,
  empreinte TEXT
) STRICT;
CREATE TABLE IF NOT EXISTS sieges (
  salon INTEGER NOT NULL REFERENCES salons (id) ON DELETE CASCADE,
  rang INTEGER NOT NULL,
  equipage TEXT NOT NULL,
  jeton TEXT,                 -- SHA-256 du jeton ; vide pour l'automate du solo
  PRIMARY KEY (salon, rang),
  UNIQUE (salon, equipage),
  UNIQUE (salon, jeton)
) STRICT, WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS coups (
  salon INTEGER NOT NULL REFERENCES salons (id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  siege INTEGER NOT NULL,
  origine TEXT NOT NULL CHECK (origine IN ('joueur', 'defaut', 'automate')),
  coup_id TEXT,               -- choisi par la page ; vide pour un coup du serveur
  coup TEXT NOT NULL,
  joue_le INTEGER NOT NULL,
  PRIMARY KEY (salon, seq),
  UNIQUE (salon, siege, coup_id)
) STRICT, WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS controles (
  id INTEGER PRIMARY KEY,
  salon INTEGER NOT NULL REFERENCES salons (id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,       -- nombre de coups joués à ce moment
  siege INTEGER NOT NULL,
  automate INTEGER NOT NULL,
  change_le INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS controles_salon ON controles (salon);
"""


@dataclass
class Dossier:
    """Tout ce que le journal sait d'un salon."""

    salon: dict
    sieges: list
    coups: list = field(default_factory=list)
    controles: list = field(default_factory=list)


class Journal:
    def __init__(self, dossier, attente_ms=5000):
        self._chemin = dossier / FICHIER
        self._attente_ms = attente_ms
        self._fil = ThreadPoolExecutor(1, thread_name_prefix="journal")
        self._base = None

    async def faire(self, operation, *arguments):
        """Exécute une méthode de ce journal dans son fil, l'une après l'autre."""
        boucle = asyncio.get_running_loop()
        return await boucle.run_in_executor(self._fil, operation, *arguments)

    def ouvrir(self):
        base = sqlite3.connect(self._chemin, isolation_level=None, check_same_thread=False)
        base.row_factory = sqlite3.Row
        base.execute(f"PRAGMA busy_timeout = {int(self._attente_ms)}")
        mode = base.execute("PRAGMA journal_mode = WAL").fetchone()[0]
        base.execute("PRAGMA synchronous = FULL")
        base.execute("PRAGMA foreign_keys = ON")
        if mode != "wal" or base.execute("PRAGMA synchronous").fetchone()[0] != 2:
            raise RuntimeError("SQLite refuse WAL ou synchronous=FULL")
        version = base.execute("PRAGMA user_version").fetchone()[0]
        if version > VERSION:
            raise RuntimeError(f"base en version {version}, ce serveur connaît la version {VERSION}")
        # Une migration future se place ici, selon la version lue.
        base.executescript(f"BEGIN IMMEDIATE; {TABLES} PRAGMA user_version = {VERSION}; COMMIT;")
        self._base = base

    async def fermer(self):
        await self.faire(self._base.close)
        self._fil.shutdown()

    @contextmanager
    def _transaction(self):
        self._base.execute("BEGIN IMMEDIATE")
        try:
            yield self._base
            self._valider()
        except BaseException:
            if self._base.in_transaction:
                self._base.execute("ROLLBACK")
            raise

    def _valider(self):
        self._base.execute("COMMIT")

    # --- Lecture ------------------------------------------------------------

    def _dossier(self, salon):
        if salon is None:
            return None

        def lignes(sql):
            return [dict(ligne) for ligne in self._base.execute(sql, (salon["id"],))]

        return Dossier(
            dict(salon),
            lignes("SELECT rang, equipage, jeton FROM sieges WHERE salon = ? ORDER BY rang"),
            lignes("SELECT * FROM coups WHERE salon = ? ORDER BY seq"),
            lignes("SELECT seq, siege, automate FROM controles WHERE salon = ? ORDER BY id"),
        )

    def lire(self, code):
        return self._dossier(
            self._base.execute("SELECT * FROM salons WHERE code = ?", (code,)).fetchone()
        )

    def lire_finie(self, relecture):
        """Partie finie de cet identifiant ; une partie en cours reste introuvable."""
        return self._dossier(self._base.execute(
            "SELECT * FROM salons WHERE relecture = ? AND fini_le IS NOT NULL", (relecture,)
        ).fetchone())

    def nombre(self):
        return self._base.execute("SELECT count(*) FROM salons").fetchone()[0]

    # --- Écriture -----------------------------------------------------------

    def creer(self, code, mode, niveau, sieges, lancement=None):
        """Nouveau salon, lancé aussitôt en solo. Lève IntegrityError si le code est pris."""
        maintenant = int(time.time())
        with self._transaction() as base:
            salon = base.execute(
                "INSERT INTO salons (code, mode, niveau, cree_le, vu_le) VALUES (?, ?, ?, ?, ?)",
                (code, mode, niveau, maintenant, maintenant),
            ).lastrowid
            for rang, (equipage, jeton) in enumerate(sieges):
                base.execute("INSERT INTO sieges VALUES (?, ?, ?, ?)", (salon, rang, equipage, jeton))
            if lancement:
                self._lancer(salon, lancement, maintenant)

    def asseoir(self, salon, rang, equipage, jeton):
        with self._transaction() as base:
            base.execute("INSERT INTO sieges VALUES (?, ?, ?, ?)", (salon, rang, equipage, jeton))
            base.execute("UPDATE salons SET vu_le = ? WHERE id = ?", (int(time.time()), salon))

    def lancer(self, salon, lancement):
        with self._transaction():
            self._lancer(salon, lancement, int(time.time()))

    def _lancer(self, salon, lancement, maintenant):
        self._base.execute(
            "UPDATE salons SET lance_le = :le, vu_le = :le, graine = :graine, reglages = :reglages,"
            " scenario = :scenario, regles = :regles, relecture = :relecture WHERE id = :salon",
            {"le": maintenant, "salon": salon} | {
                c: json.dumps(v) if isinstance(v, dict) else v
                for c, v in lancement.items() if c != "automates"
            },
        )
        for siege in lancement["automates"]:
            self._controler(salon, 0, siege, True, maintenant)

    def _controler(self, salon, seq, siege, automate, maintenant):
        self._base.execute(
            "INSERT INTO controles (salon, seq, siege, automate, change_le) VALUES (?, ?, ?, ?, ?)",
            (salon, seq, siege, int(automate), maintenant),
        )

    def controler(self, salon, seq, siege, automate):
        with self._transaction():
            self._controler(salon, seq, siege, automate, int(time.time()))

    def jouer(self, salon, seq, siege, origine, coup_id, coup, *, confier=False, empreinte=None):
        """Un coup et tout ce qu'il entraîne, dans une seule transaction."""
        maintenant = int(time.time())
        with self._transaction() as base:
            base.execute(
                "INSERT INTO coups VALUES (?, ?, ?, ?, ?, ?, ?)",
                (salon, seq, siege, origine, coup_id, coup, maintenant),
            )
            if confier:
                self._controler(salon, seq + 1, siege, True, maintenant)
            if empreinte:
                base.execute(
                    "UPDATE salons SET fini_le = ?, empreinte = ? WHERE id = ?",
                    (maintenant, empreinte, salon),
                )
            if origine == JOUEUR:
                base.execute("UPDATE salons SET vu_le = ? WHERE id = ?", (maintenant, salon))

    def quitter(self, salon):
        """La dernière personne connectée vient de partir."""
        with self._transaction() as base:
            base.execute("UPDATE salons SET vu_le = ? WHERE id = ?", (int(time.time()), salon))

    def nettoyer(self, ouverts, limites):
        """Efface les parties trop vieilles, sauf celles que quelqu'un a ouvertes."""
        maintenant = int(time.time())
        with self._transaction() as base:
            vieux = base.execute(
                "SELECT id, code FROM salons WHERE"
                " (lance_le IS NULL AND vu_le < ?)"
                " OR (lance_le IS NOT NULL AND fini_le IS NULL AND vu_le < ?)"
                " OR fini_le < ?",
                (maintenant - limites.attente_s, maintenant - limites.abandon_s,
                 maintenant - limites.finie_s),
            ).fetchall()
            effaces = [(salon["id"],) for salon in vieux if salon["code"] not in ouverts]
            base.executemany("DELETE FROM salons WHERE id = ?", effaces)
        return len(effaces)
