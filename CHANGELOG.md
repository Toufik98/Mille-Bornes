# Changements

## Non publié
- À deux, 8 tours chacun au lieu de 12 : entre automates, les 8 îles étaient toutes balisées avant la fin. Les parties déjà commencées gardent leur longueur.
- Niveau Facile plus accessible : il choisit parmi trois trajets différents.
- Page Méthode : ce que les simulations disent de l'équilibre, et ce qu'elles ne disent pas ; de quel programme vient chaque chiffre.
- Page Règles : nombres exacts, coût de chaque pas, rôle du Port, liaison coupée dans le ciel, égalités, et un exemple dessiné en deux tours. Les nombres sont comparés au moteur à chaque essai.
- Version de 2023 rangée dans `ancien/`.
- Plateau en 2D : un vent, une case, une destination, puis « Valider », à la souris, au doigt ou au clavier. Coût, élan restant et points sont annoncés avant de valider ; tout s'annule.
- Plateau en 2D, corrections : une balise n'apparaît qu'à l'arrivée du pion ; le bouton du relief ne couvre plus de case sur un téléphone ; la partie guidée tient dans un écran de 360 × 640.
- Le plateau entier et les choix restent utilisables sur un téléphone en paysage, sur un écran agrandi à 200 % et avec un texte deux fois plus grand.
- Partie guidée : chaque conseil dépend de l'état réel de la partie, et la case à viser est mise en évidence. « Passer l'explication » reste valable après un rechargement.
- Les îles portent une lettre, sur le plateau, dans les derniers coups et dans le tableau.
- Gains lisibles et élan distinct des points ; bouton « Rejouer » à la fin ; une phrase explique pourquoi le relief ne peut pas s'afficher.
- Pose refusée : la raison est donnée. Tableau des points : les colonnes disent qu'il s'agit de points.
- Premier écran : un coup d'exemple joué sur le plateau, et un tour expliqué en trois lignes.
- Vue en relief (3D), au choix par un bouton et chargée seulement à la demande. Si elle ne peut pas s'afficher, le plateau à plat revient.
- Page Méthode : ce que le navigateur et le serveur gardent, et pendant combien de temps.
- Squelette de Rafalune, issu du gabarit `realtime` : API, page, tests, CI et analyse CodeQL.
