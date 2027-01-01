/** Le seul fichier qui connaît Three.js : des calques de formes répétées, une caméra, une image à la demande. */
import {
  BufferAttribute, BufferGeometry, Color, DirectionalLight, HemisphereLight, InstancedMesh, Matrix4, MeshLambertMaterial,
  PCFShadowMap, PerspectiveCamera, Quaternion, Scene, Vector3, WebGLRenderer,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { Forme } from "./formes.ts";
import type { Point } from "./geometrie.ts";

export interface Lieu { ou: Point; angle?: number; taille?: Point; teinte?: string }
/** Remplace tous les exemplaires d'une forme. Ne fait rien si rien n'a changé. */
export type Calque = (lieux: Lieu[]) => void;
export interface Options {
  max: number;
  ombre?: boolean;
  /** Toujours visible, même derrière un relief. */
  dessus?: boolean;
}

const HAUT = new Vector3(0, 1, 0);

export function ouvrirRendu(toile: HTMLCanvasElement, demander: () => void) {
  const rendu = new WebGLRenderer({ canvas: toile, antialias: true });
  rendu.shadowMap.enabled = true;
  rendu.shadowMap.type = PCFShadowMap;
  rendu.shadowMap.autoUpdate = false;
  const monde = new Scene(), fond = new Color();
  monde.background = fond;
  const matiere = new MeshLambertMaterial({ vertexColors: true });
  const matiereDessus = new MeshLambertMaterial({ vertexColors: true, depthTest: false, depthWrite: false, transparent: true });
  const mailles: InstancedMesh[] = [];

  const ciel = new HemisphereLight("#e8f4ff", "#5a6a70", 1.9);
  const soleil = new DirectionalLight("#fff1d6", 2.4);
  soleil.position.set(-5, 9, -4);
  soleil.castShadow = true;
  soleil.shadow.mapSize.set(1024, 1024);
  Object.assign(soleil.shadow.camera, { left: -7.5, right: 7.5, top: 7.5, bottom: -7.5, near: 1, far: 22 });
  soleil.shadow.radius = 2.5;
  soleil.shadow.normalBias = 0.04;
  monde.add(ciel, soleil);

  const camera = new PerspectiveCamera(20, 1, 1, 120);
  const commandes = new OrbitControls(camera, toile);
  Object.assign(commandes, { enableDamping: false, enablePan: false, maxPolarAngle: 1.05, minDistance: 10, maxDistance: 70 });
  commandes.addEventListener("change", demander);
  const tactile = { ...commandes.touches };
  let largeur = 1, hauteur = 1;

  function geometrie(forme: Forme): BufferGeometry {
    const c = new Color(), lineaires = new Float32Array(forme.couleurs.length);
    for (let i = 0; i < lineaires.length; i += 3) c.setRGB(forme.couleurs[i]!, forme.couleurs[i + 1]!, forme.couleurs[i + 2]!, "srgb").toArray(lineaires, i);
    return new BufferGeometry()
      .setAttribute("position", new BufferAttribute(new Float32Array(forme.sommets), 3))
      .setAttribute("normal", new BufferAttribute(new Float32Array(forme.normales), 3))
      .setAttribute("color", new BufferAttribute(lineaires, 3));
  }

  return {
    calque(forme: Forme, { max, ombre = false, dessus = false }: Options): Calque {
      const maille = new InstancedMesh(geometrie(forme), dessus ? matiereDessus : matiere, max);
      maille.castShadow = ombre;
      maille.receiveShadow = !dessus;
      maille.frustumCulled = false;
      maille.visible = false;
      maille.renderOrder = dessus ? 1 : 0;
      monde.add(maille);
      mailles.push(maille);
      const m = new Matrix4(), q = new Quaternion(), v = new Vector3(), t = new Vector3(), c = new Color();
      let montre = "[]";
      return (lieux) => {
        const cle = JSON.stringify(lieux);
        if (cle === montre) return;
        montre = cle;
        maille.count = lieux.length;
        maille.visible = lieux.length > 0;
        lieux.forEach(({ ou, angle = 0, taille = [1, 1, 1], teinte }, i) => {
          maille.setMatrixAt(i, m.compose(v.set(...ou), q.setFromAxisAngle(HAUT, -angle), t.set(...taille)));
          if (teinte) maille.setColorAt(i, c.set(teinte));
        });
        maille.instanceMatrix.needsUpdate = true;
        if (maille.instanceColor) maille.instanceColor.needsUpdate = true;
        if (ombre) rendu.shadowMap.needsUpdate = true;
        demander();
      };
    },
    fond(couleur: string) { fond.set(couleur); demander(); },
    image: () => rendu.render(monde, camera),
    taille(l: number, h: number, densite: number) {
      [largeur, hauteur] = [l, h];
      rendu.setPixelRatio(densite);
      rendu.setSize(l, h, false);
      camera.aspect = l / h;
      camera.updateProjectionMatrix();
      demander();
    },
    /** Inclinaison depuis la verticale, en radians. */
    camera(inclinaison: number, distance: number) {
      // Incliné, le fond du plateau paraît plus petit : viser un peu en avant le recentre.
      commandes.target.set(0, 0, Math.sin(inclinaison));
      camera.position.setFromSphericalCoords(distance, inclinaison, 0).add(commandes.target);
      commandes.update();
      camera.updateMatrixWorld();
    },
    /** Sans gestes, un doigt posé sur le plateau fait défiler la page. */
    gestesTactiles(actifs: boolean) {
      commandes.touches = actifs ? { ...tactile } : { ONE: null, TWO: null };
      toile.style.touchAction = actifs ? "none" : "pan-y";
    },
    /** Direction du bas de l'écran, à plat sur le plateau. */
    versLeBas(): [x: number, z: number] {
      const x = camera.position.x - commandes.target.x, z = camera.position.z - commandes.target.z, l = Math.hypot(x, z) || 1;
      return [x / l, z / l];
    },
    /** Point du plateau, en pixels dans la toile. */
    projeter(p: Point): [x: number, y: number] {
      const v = new Vector3(...p).project(camera);
      return [((v.x + 1) / 2) * largeur, ((1 - v.y) / 2) * hauteur];
    },
    rayon(x: number, y: number): { origine: Point; sens: Point } {
      const o = camera.position, s = new Vector3((x / largeur) * 2 - 1, 1 - (y / hauteur) * 2, 0.5).unproject(camera).sub(o).normalize();
      return { origine: [o.x, o.y, o.z], sens: [s.x, s.y, s.z] };
    },
    fermer() {
      commandes.removeEventListener("change", demander);
      commandes.dispose();
      for (const maille of mailles) { maille.geometry.dispose(); maille.dispose(); }
      matiere.dispose();
      matiereDessus.dispose();
      soleil.dispose();
      rendu.dispose();
      if (!rendu.getContext().isContextLost()) rendu.forceContextLoss();
    },
  };
}
export type Rendu = ReturnType<typeof ouvrirRendu>;
