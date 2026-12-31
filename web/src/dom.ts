type Enfant = Node | string | null | false | undefined;
type Attributs = Record<string, string | number | boolean | ((e: Event) => void) | null | undefined>;

/** Crée un élément. `onclick` et les autres `on…` sont des écouteurs ; un attribut faux ou nul est omis. */
export function el<K extends keyof HTMLElementTagNameMap>(nom: K, attributs: Attributs = {}, ...enfants: Enfant[]): HTMLElementTagNameMap[K] {
  const noeud = document.createElement(nom);
  for (const [cle, valeur] of Object.entries(attributs)) {
    if (typeof valeur === "function") noeud.addEventListener(cle.slice(2), valeur);
    else if (valeur !== false && valeur != null) noeud.setAttribute(cle, valeur === true ? "" : String(valeur));
  }
  remplir(noeud, ...enfants);
  return noeud;
}

/** Remplace tout le contenu. */
export function remplir(noeud: Element, ...enfants: Enfant[]): void {
  noeud.replaceChildren(...enfants.filter((e): e is Node | string => e != null && e !== false));
}

/** N'écrit que ce qui change : une zone lue à voix haute ne répète pas le même texte. */
export function ecrire(noeud: Element, texte: string): void {
  if (noeud.textContent !== texte) noeud.textContent = texte;
}
