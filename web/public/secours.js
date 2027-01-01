/* Si le jeu ne démarre pas (module bloqué, réseau coupé), le dit et propose de recharger.
   Script classique, chargé avant les modules : il marche même quand aucun d'eux n'arrive.
   Le jeu, en démarrant, remplace tout <main>, donc aussi ce message. */
(function () {
  function montrer() {
    var secours = document.getElementById("secours");
    if (!secours || !secours.hidden) return;
    document.getElementById("attente").hidden = true;
    secours.hidden = false;
    secours.querySelector("button").addEventListener("click", function () { location.reload(); });
  }
  // « true » : l'échec de chargement d'un script ne remonte pas, il faut l'écouter en descendant.
  addEventListener("error", function (e) {
    if (e.target === window || e.target.localName === "script") montrer();
  }, true);
  // Une réponse qui n'arrive jamais ne déclenche aucune erreur.
  setTimeout(montrer, 15000);
})();
