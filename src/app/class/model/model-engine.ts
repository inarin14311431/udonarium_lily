// three.js を使う部分。必要になったときだけ読み込む(import() で分割される)。
import { VRM, VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader';
import { FigureView, FRAME_SCALE } from './figure-view';

export interface LoadedModel {
  vrm: VRM;
  scene: THREE.Scene;
  pivot: THREE.Group;      // 体の中心。傾き(roll)はここを回す
  light: THREE.DirectionalLight;
  height: number;          // 立ち姿の身長(m)
  headY: number;           // 頭の骨の高さ(体の中心が 0)。顔の構図に使う
}

export async function parseModel(data: ArrayBuffer, maxTextureSize: number): Promise<LoadedModel> {
  let loader = new GLTFLoader();
  loader.register(parser => new VRMLoaderPlugin(parser));
  let gltf = await loader.parseAsync(data, '');
  let vrm = gltf.userData['vrm'] as VRM;
  if (!vrm) throw new Error('VRM ではありません');

  VRMUtils.rotateVRM0(vrm); // VRM 0.x も +Z 向きにそろえる
  if (0 < maxTextureSize) shrinkTextures(vrm.scene, maxTextureSize);
  applyStandingPose(vrm);
  vrm.scene.traverse(object => object.frustumCulled = false);

  let box = measure(vrm.scene);
  let height = Math.max(box.max.y - box.min.y, 0.1);
  vrm.scene.position.y -= box.min.y + height / 2;

  let pivot = new THREE.Group();
  pivot.add(vrm.scene);
  let scene = new THREE.Scene();
  scene.add(pivot);
  scene.add(new THREE.AmbientLight(0xffffff, 0.4));
  let light = new THREE.DirectionalLight(0xffffff, Math.PI * 0.85);
  scene.add(light);

  scene.updateMatrixWorld(true);
  let head = vrm.humanoid.getRawBoneNode('head');
  let headY = head ? head.getWorldPosition(new THREE.Vector3()).y : height * 0.35;

  return { vrm: vrm, scene: scene, pivot: pivot, light: light, height: height, headY: headY };
}

// GPU と画像のメモリを解放する(MToon の画像は uniforms にあるので自分で集めて捨てる)
export function disposeModel(model: LoadedModel) {
  let textures = collectTextures(model.scene);
  VRMUtils.deepDispose(model.scene);
  textures.forEach(texture => {
    texture.dispose();
    let image = texture.image as any;
    if (image && image.close) image.close();
  });
}

// T ポーズのままだと横に広いので、腕を下ろす
function applyStandingPose(vrm: VRM) {
  let sign = vrm.meta.metaVersion === '0' ? 1 : -1;
  let leftArm = vrm.humanoid.getNormalizedBoneNode('leftUpperArm');
  let rightArm = vrm.humanoid.getNormalizedBoneNode('rightUpperArm');
  if (leftArm) leftArm.rotation.z = sign * 1.25;
  if (rightArm) rightArm.rotation.z = -sign * 1.25;
  vrm.update(0);
  // 揺れもの(髪など)が落ち着くまで進めておく
  for (let i = 0; i < 90; i++) vrm.update(1 / 30);
}

function measure(root: THREE.Object3D): THREE.Box3 {
  root.updateMatrixWorld(true);
  let box = new THREE.Box3();
  let point = new THREE.Vector3();
  root.traverse(object => {
    let mesh = object as THREE.SkinnedMesh;
    if (!mesh.isMesh) return;
    let position = mesh.geometry.getAttribute('position');
    for (let i = 0; i < position.count; i += 3) {
      mesh.getVertexPosition(i, point); // 姿勢を反映した頂点位置
      box.expandByPoint(point.applyMatrix4(mesh.matrixWorld));
    }
  });
  return box;
}

function collectTextures(root: THREE.Object3D): Set<THREE.Texture> {
  let textures = new Set<THREE.Texture>();
  root.traverse(object => {
    let mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    let materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (let material of materials) {
      for (let value of Object.values(material)) {
        if (value && (value as THREE.Texture).isTexture) textures.add(value as THREE.Texture);
      }
      let uniforms = (material as THREE.ShaderMaterial).uniforms || {};
      for (let uniform of Object.values(uniforms)) {
        if (uniform.value && (uniform.value as THREE.Texture).isTexture) textures.add(uniform.value as THREE.Texture);
      }
    }
  });
  return textures;
}

// 大きいテクスチャは GPU に送る前に縮小する(コマは小さく表示するため)
function shrinkTextures(root: THREE.Object3D, maxSize: number) {
  let textures = collectTextures(root);
  let shrunk = new Map<any, HTMLCanvasElement>();
  textures.forEach(texture => {
    let image = texture.image as any;
    if (!image || !image.width || Math.max(image.width, image.height) <= maxSize) return;
    let canvas = shrunk.get(image);
    if (!canvas) {
      let scale = maxSize / Math.max(image.width, image.height);
      canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
      shrunk.set(image, canvas);
    }
    texture.image = canvas;
    texture.needsUpdate = true;
  });
  shrunk.forEach((canvas, image) => { if (image.close) image.close(); });
}

// WebGL の描画器は1つだけ持ち、結果を各コマの 2D canvas にコピーする
let renderer: THREE.WebGLRenderer = null;
let camera: THREE.OrthographicCamera = null;
let rendererSize = 0;

function getRenderer(size: number): THREE.WebGLRenderer {
  if (!renderer) {
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    renderer.setPixelRatio(1);
    renderer.domElement.addEventListener('webglcontextlost', event => event.preventDefault());
    camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 40);
  }
  if (rendererSize !== size) {
    renderer.setSize(size, size, false);
    rendererSize = size;
  }
  return renderer;
}

export function renderFigure(model: LoadedModel, view: FigureView, target: HTMLCanvasElement, size: number) {
  let webgl = getRenderer(size);
  let half = model.height * FRAME_SCALE / 2;
  camera.left = camera.bottom = -half;
  camera.right = camera.top = half;
  camera.updateProjectionMatrix();

  let direction = new THREE.Vector3(view.direction.x, view.direction.y, view.direction.z).normalize();
  camera.position.copy(direction).multiplyScalar(model.height * 4);
  camera.up.set(view.up.x, view.up.y, view.up.z).normalize();
  camera.lookAt(0, 0, 0);

  model.light.position.copy(direction).add(new THREE.Vector3(0.3, 0.8, 0)).normalize();
  model.pivot.rotation.z = -view.roll * Math.PI / 180;

  webgl.render(model.scene, camera);

  if (target.width !== size || target.height !== size) target.width = target.height = size;
  let context = target.getContext('2d');
  context.clearRect(0, 0, size, size);
  context.drawImage(webgl.domElement, 0, 0);
}
