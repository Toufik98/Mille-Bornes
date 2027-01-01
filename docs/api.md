# API de Rafalune

Chemin public : `/projects/rafalune/api/v1`. Le schéma HTTP complet est dans `/projects/rafalune/api/openapi.json` ;
ce document décrit surtout la partie, qui se joue par WebSocket. Le serveur juge tous les coups : la page affiche la
vue reçue et ne recode aucune règle.

## Avant la partie (HTTP)

La page tire un **jeton** de 128 bits (32 caractères hexadécimaux minuscules) et le garde. Il prouve sa place : il
voyage dans le corps des demandes, jamais dans une URL. Le serveur n'en garde que le SHA-256.

| Demande | Corps | Réponse |
|---|---|---|
| `GET /equipages` | | Noms permis : `[{id, fr, en}]`. Partout ailleurs, seul `id` circule. |
| `POST /salons` | `{mode, jeton, equipage?, niveau?}` | 201 `{code, mode, rang, equipage, lance}` |
| `POST /salons/{code}/sieges` | `{jeton, equipage?}` | 201, ou 200 si ce jeton a déjà sa place |
| `POST /salons/{code}/lancement` | `{jeton}` | 200 ; par le créateur (rang 0), dès deux joueurs |
| `GET /relectures/{id}` | | Partie finie, étape par étape |

`mode` vaut `salon` (2 à 4 personnes), `solo` ou `guide` : ces deux derniers sont lancés dans le même appel. `niveau`
(`facile` ou `normal`) ne vaut que pour `solo`. Sans `equipage`, le serveur en tire un libre. Prendre un siège et lancer
peuvent être répétés sans effet de plus ; répéter `POST /salons` crée un autre salon.

Tous les refus ont la même forme ; `code` est stable, `message` peut changer :

```json
{"detail": {"code": "equipage_pris", "message": "…", "libres": ["heron", "sterne"]}}
```

| Statut | Codes |
|---|---|
| 403 | `origine`, `pas_createur` |
| 404, 405 | `inconnu`, `chemin_inconnu`, `methode_refusee` |
| 409 | `complet`, `deja_lance`, `equipage_pris` (avec `libres`), `trop_peu` |
| 413, 422 | `trop_gros`, `invalide` (avec `champs`) |
| 429 | `debit` (avec l'en-tête `Retry-After`) |
| 410 | `partie_illisible` : les règles ont changé depuis cette partie, ou son journal est abîmé |
| 500 | `relecture_incoherente` |
| 503 | `panne` (rien n'est enregistré, recommencer), `sature` |

## La partie (WebSocket)

Adresse : `/salons/{code}/ws`. Chaque message est un objet JSON avec `"v": 1` et `type`, sans champ en plus.

### De la page

| Message | Rôle |
|---|---|
| `{type: "entrer", jeton}` | Premier message, dans les 5 s. Rend aussi la place tenue par l'automate. |
| `{type: "coup", coup_id, seq, coup}` | Jouer. `seq` est celui du dernier état reçu, `coup_id` un identifiant neuf (1 à 64 lettres, chiffres, `-` ou `_`). |
| `{type: "apercu", ref, seq, pose, trajet}` | Essayer sans jouer. `ref` augmente à chaque demande ; une `ref` déjà dépassée est ignorée. |
| `{type: "reprendre"}` | Reprendre sa place à l'automate, ou redemander l'état. |

Sans réponse à un coup (coupure, `panne`), renvoyer **le même message**, avec le même `coup_id` : il ne comptera
qu'une fois.

### Du serveur

**`salon`** : à l'entrée, puis à chaque arrivée ou départ tant que la partie n'est pas lancée.

```json
{"v":1,"type":"salon","code":"K7M2QX","mode":"salon","niveau":null,"rang":0,"createur":0,"lance":false,
 "places":[{"rang":0,"equipage":"sterne","present":true}]}
```

**`etat`** : au lancement, à l'entrée dans une partie lancée, après chaque coup, et quand une présence ou la tenue d'un
siège change. Il contient toujours la vue entière : la page peut oublier l'état précédent.

| Champ | Sens |
|---|---|
| `seq` | Nombre de coups joués. |
| `siege` | Siège de qui reçoit le message : sa place dans l'ordre de jeu, tirée au lancement. |
| `regles` | Version des règles et nombres de la partie, dont `tours_par_joueur` : 8 à deux ou trois, 6 à quatre. |
| `origine` | `joueur`, `defaut` ou `automate` ; `null` si aucun coup n'a été joué. |
| `evenements` | Ce que ce coup a changé, dans l'ordre, pour l'animer. |
| `vue` | Tout ce qui est public, identique pour tous. |
| `presents` | Par siège : la personne est connectée. Toujours vrai pour l'adversaire du solo. |
| `echeance` | Millisecondes restantes au moment de l'envoi, ou `null` sans délai. |
| `relecture` | Identifiant à donner à `GET /relectures/{id}`, à la fin seulement ; `null` avant. |

La graine n'apparaît que dans l'état final. Ni l'ordre du sac ni l'empreinte ne sont envoyés avant.

**`apercu`** : `{ref, seq, cout, reste, score, voisines, atteignables}`.

**`refus`** : `{code}`, avec `motif` pour un coup illégal, et `coup_id` ou `ref` de la demande.

| Code | Sens |
|---|---|
| `illegal` | Contraire aux règles ; `motif` : `tuile_absente`, `case_interdite`, `non_voisine`, `deja_passee`, `sens_interdit`, `energie`, `dir_invalide`, `mal_forme`. |
| `perime`, `hors_tour`, `fini` | Trop tard, pas son tour, partie finie. Après un `coup`, l'état à jour suit. |
| `id_reutilise` | Ce `coup_id` a déjà servi pour un autre contenu (`seq` compris). |
| `debit` | Trop de messages ; celui-ci est ignoré. |
| `panne` | Écriture impossible : le coup n'a pas compté. |
| `inconnu` | Code ou jeton inconnu, sans dire lequel. |
| `sature` | Trop de connexions ou de parties. |
| `partie_illisible` | Les règles ont changé depuis cette partie, ou son journal est abîmé. |

| Fermeture | Sens | Se reconnecter ? |
|---|---|---|
| 1008 | Entrée refusée, ou débit dépassé trop longtemps | non |
| 1008, raison `entree` | Pas de message `entrer` à temps (page lente) | oui |
| 1009 | Message de plus de 4096 octets | non |
| 1013 | Serveur plein ou en panne | plus tard |
| 4001 | La même place est ouverte dans une autre page | non |
| autre | Coupure | oui, en attendant un peu plus à chaque essai |

## Absence

En salon, un tour dure 60 s, que le joueur soit connecté ou non ; ensuite, un coup par défaut est joué. Au troisième de
suite, l'automate Normal prend le siège jusqu'à ce que la personne entre, envoie `reprendre` ou joue. Elle a alors
60 s entières et le compte repart de zéro. Il n'y a pas de délai en solo. Quand plus personne n'est connecté, la partie
s'arrête ; elle reprend, avec 60 s entières, au premier retour, même après un redémarrage du serveur.

## Changement de règles

Chaque partie garde la version des règles avec laquelle elle a commencé, et le serveur ne connaît que la version
courante. Un changement ferme donc les parties en cours et rend les anciennes relectures illisibles : les deux
répondent `partie_illisible`.

Les nombres (tours, énergies, points) sont gardés avec chaque partie : les changer ne change pas la version. Une partie
commencée à 12 tours chacun se finit et se revoit à 12 tours.

## Limites

| Portée | Limite |
|---|---|
| Connexion | 5 messages/s (20 d'un coup), 10 aperçus/s (30 d'un coup), 4096 octets par message |
| Adresse | 10 salons/h, 60 parties solo ou guidées/h, 20 connexions, 20 codes faux en 10 min, 5 demandes/s (40 d'un coup) |
| Serveur | 800 connexions, 200 salons où quelqu'un est connecté, 10 000 parties gardées |
| Garde | salon non lancé 30 min, partie abandonnée 24 h, partie finie 30 jours |

L'adresse du visiteur est la dernière valeur de `X-Forwarded-For`, lue seulement si la connexion vient d'un réseau
interne (Caddy). Elle sert à calculer une clé gardée en mémoire ; l'API ne l'écrit jamais.

## Données et restauration

Tout est dans `/data/rafalune.sqlite3` (volume `parties`), créé au démarrage. Un coup est écrit avant d'être diffusé, avec
`journal_mode=WAL` et `synchronous=FULL`, le réglage que la
[documentation de SQLite](https://www.sqlite.org/pragma.html#pragma_synchronous) donne comme durable après une coupure
de courant.

Pour restaurer, le serveur doit être arrêté :

1. `docker compose stop rafalune-api` ;
2. dans le volume, mettre de côté `rafalune.sqlite3`, `rafalune.sqlite3-wal` et `rafalune.sqlite3-shm` : un ancien `-wal`
   à côté d'une copie restaurée l'abîmerait ;
3. y placer la copie sous le nom `rafalune.sqlite3`, propriétaire 10001 ;
4. vérifier : `PRAGMA integrity_check` répond `ok` ;
5. `docker compose up -d --wait rafalune-api`, puis ouvrir une relecture : le serveur rejoue la partie et compare
   l'empreinte finale à celle du journal.

Les coups joués après la copie sont perdus ; les parties reprennent à l'état copié.
`test_restauration_d_une_sauvegarde` joue cette procédure, hors Docker.
