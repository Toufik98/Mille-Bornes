const button = document.querySelector("#langue");
button.addEventListener("click", () => {
  const next = document.documentElement.lang === "fr" ? "en" : "fr";
  document.documentElement.lang = next;
  button.textContent = next === "fr" ? "English" : "Français";
  for (const node of document.querySelectorAll("[data-fr]")) node.textContent = node.dataset[next];
});

// Chemins relatifs : ils suivent <base>, donc le chemin public du projet.
const response = await fetch("health");
document.querySelector("#etat").textContent = response.ok ? `Version ${(await response.json()).version}` : "—";
