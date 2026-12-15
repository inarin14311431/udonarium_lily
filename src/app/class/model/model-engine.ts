// three.js を使う部分。必要になったときだけ読み込む(import() で分割される)。
import { VRM, VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { ActionLayer } from './action';
import { actionExpressions, applyActionBones } from './action-engine';
import { FigureView, FRAME_SCALE, PropProjection } from './figure-view';
import { Gait, MOTION_TUNE } from './piece-motion';
import type { PoseLayer } from './pose';
import { applyPose, buildRig, resetPose, Rig } from './pose-engine';
import { parseProp, PropShape } from './prop-engine';

export interface HeadTurn { yaw: number; pitch: number; roll: number; } // 度

export interface LoadedModel {
  vrm: VRM;
  scene: THREE.Scene;
  pivot: THREE.Group;      // 体の中心。傾き(roll)はここを回す
  light: THREE.DirectionalLight;
  height: number;          // 立ち姿の身長(m)
  headY: number;           // 頭の骨の高さ(体の中心が 0)。顔の構図に使う
  legRatio: number;        // 脚の長さ / 身長。歩幅に使う
  hipsY: number;           // 立ち姿の腰の高さ(骨の座標)
  rig: Rig;                // ポーズの計算に使う寸法
  frame: number;           // 描く正方形の一辺 / 身長
  prop: PropShape;         // 置物のときだけ。vrm は null で、上の骨の寸法は使わない
}

export async function parseModel(data: ArrayBuffer, maxTextureSize: number, isProp = false): Promise<LoadedModel> {
  if (isProp) {
    let prop = await parseProp(data);
    if (0 < maxTextureSize) shrinkTextures(prop.scene, maxTextureSize);
    return {
      vrm: null, scene: prop.scene, pivot: prop.pivot, light: prop.light, height: 1,
      headY: 0, legRatio: 0, hipsY: 0, rig: null, frame: prop.frame, prop: prop,
    };
  }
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

  let boneY = (name: 'leftUpperLeg' | 'leftFoot') => vrm.humanoid.getRawBoneNode(name)?.getWorldPosition(new THREE.Vector3()).y;
  let leg = boneY('leftUpperLeg') - boneY('leftFoot');
  let legRatio = 0 < leg ? leg / height : 0.48;
  let hipsY = vrm.humanoid.getNormalizedBoneNode('hips')?.position.y || 0;

  let rig = buildRig(vrm, height);

  return {
    vrm: vrm, scene: scene, pivot: pivot, light: light, height: height, headY: headY, legRatio: legRatio, hipsY: hipsY, rig: rig,
    frame: FRAME_SCALE, prop: null,
  };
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

// 歩く・走る姿勢。モデルは同じ種類のコマで共有するので、描くたびに当て直す。
// 揺れもの(髪など)は計算せず、体に付いたまま動かす
function applyGait(model: LoadedModel, gait: Gait) {
  let humanoid = model.vrm.humanoid;
  let flip = model.vrm.meta.metaVersion === '0' ? -1 : 1; // 0.x は前後が逆
  let { phase, move, run } = gait;
  let value = (key: keyof typeof MOTION_TUNE.walk) => MOTION_TUNE.walk[key] + (MOTION_TUNE.run[key] - MOTION_TUNE.walk[key]) * run;
  let bone = (name: Parameters<typeof humanoid.getNormalizedBoneNode>[0]) => humanoid.getNormalizedBoneNode(name);
  let turnX = (name: Parameters<typeof bone>[0], angle: number) => { let node = bone(name); if (node) node.rotation.x = flip * angle; };

  for (let [side, p, mirror] of [['left', phase, 1], ['right', phase + Math.PI, -1]] as const) {
    let upper = -value('swing') * Math.sin(p) * move;
    let knee = (0.08 + value('knee') * Math.max(0, Math.cos(p))) * move;
    turnX(`${side}UpperLeg`, upper - value('lean') * 0.3 * move);
    turnX(`${side}LowerLeg`, knee);
    turnX(`${side}Foot`, -(upper + knee) * 0.6);
    turnX(`${side}UpperArm`, value('arm') * Math.sin(p) * move);
    let elbow = bone(`${side}LowerArm`);
    if (elbow) elbow.rotation.y = -mirror * value('elbow') * move;
  }
  turnX('spine', value('lean') * move);
  let spine = bone('spine');
  if (spine) spine.rotation.y = -0.1 * Math.sin(phase) * move;
  let hips = bone('hips');
  if (hips) {
    hips.rotation.y = 0.07 * Math.sin(phase) * move;
    hips.position.y = model.hipsY + (value('bob') * Math.cos(2 * phase) - 0.03 * run) * model.height * 0.6 * move;
  }
}

// カメラの首の向きを、首と頭に分けて大きめに付ける
function applyHead(model: LoadedModel, turn: HeadTurn) {
  let humanoid = model.vrm.humanoid;
  let sign = model.vrm.meta.metaVersion === '0' ? -1 : 1;
  let { gain, maxYaw, maxPitch, maxRoll, neck } = MOTION_TUNE.head;
  let angle = (value: number, max: number) => Math.max(-max, Math.min(max, (value || 0) * gain)) * Math.PI / 180;
  let yaw = angle(turn?.yaw, maxYaw);
  let pitch = sign * angle(turn?.pitch, maxPitch);
  let roll = -sign * angle(turn?.roll, maxRoll);

  let neckNode = humanoid.getNormalizedBoneNode('neck');
  let headNode = humanoid.getNormalizedBoneNode('head');
  let share = neckNode ? neck : 0;
  neckNode?.rotation.set(pitch * share, yaw * share, roll * share, 'YXZ');
  headNode?.rotation.set(pitch * (1 - share), yaw * (1 - share), roll * (1 - share), 'YXZ');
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
let rendererSize = '';
let propCamera: THREE.PerspectiveCamera = null;

function getRenderer(size: number, height: number = size): THREE.WebGLRenderer {
  if (!renderer) {
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    renderer.setPixelRatio(1);
    renderer.domElement.addEventListener('webglcontextlost', event => event.preventDefault());
    camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 40);
    renderer.domElement.addEventListener('webglcontextrestored', () => environment = null);
  }
  if (rendererSize !== `${size}x${height}`) {
    renderer.setSize(size, height, false);
    rendererSize = `${size}x${height}`;
  }
  return renderer;
}

export function renderFigure(
  model: LoadedModel, view: FigureView, target: HTMLCanvasElement, size: number, gait: Gait, poses: PoseLayer[], head: HeadTurn,
  actions: ActionLayer[], scale: number // scale: 描く範囲を広げる倍率
) {
  let webgl = getRenderer(size);
  // 立ち姿 → 歩き → ポーズ → 首 → アクション の順に重ねる
  resetPose(model.vrm);
  applyGait(model, gait);
  applyPose(model.vrm, model.rig, poses);
  applyHead(model, head);
  applyActionBones(model.vrm, actions, true);
  model.vrm.humanoid.update();
  // コマの表情はアクションのものだけ(小物の出し入れ)
  let manager = model.vrm.expressionManager;
  if (manager) {
    manager.expressions.forEach((expression: any) => expression.overrideBlink = expression.overrideMouth = 'none');
    manager.resetValues();
    actionExpressions(model.vrm, actions).forEach((item, name) => manager.setValue(name, item.value * item.weight));
    manager.update();
  }
  model.vrm.nodeConstraintManager?.update();
  capture(model, view, target, size, model.height * FRAME_SCALE * scale / 2);
}

// 金属などの質感(PBR)が暗くならないように、置物には周りの映り込みを付ける
let environment: THREE.Texture = null;

// turn: 向きの補正(度)
export function renderProp(model: LoadedModel, view: FigureView, target: HTMLCanvasElement, size: number, turn: number) {
  let webgl = getRenderer(size);
  if (!environment) {
    let generator = new THREE.PMREMGenerator(webgl);
    environment = generator.fromScene(new RoomEnvironment(), 0.04).texture;
    generator.dispose();
  }
  model.scene.environment = environment;
  model.prop.content.rotation.y = turn * Math.PI / 180;
  capture(model, view, target, size, model.frame / 2);
}

// 地形の置物は、盤面の視点そのものから透視投影で描く(projection は figure-view の computePropProjection)
export function renderPropView(model: LoadedModel, projection: PropProjection, target: HTMLCanvasElement, width: number, height: number, turn: number) {
  let webgl = getRenderer(width, height);
  if (!environment) {
    let generator = new THREE.PMREMGenerator(webgl);
    environment = generator.fromScene(new RoomEnvironment(), 0.04).texture;
    generator.dispose();
  }
  model.scene.environment = environment;
  model.prop.content.rotation.y = turn * Math.PI / 180;
  model.pivot.rotation.z = 0;

  let { eye, right, up, normal, light, distance, left, top } = projection;
  if (!propCamera) propCamera = new THREE.PerspectiveCamera();
  let basis = new THREE.Matrix4().makeBasis(
    new THREE.Vector3(right.x, right.y, right.z), new THREE.Vector3(up.x, up.y, up.z), new THREE.Vector3(normal.x, normal.y, normal.z));
  propCamera.quaternion.setFromRotationMatrix(basis);
  propCamera.position.set(eye.x, eye.y, eye.z);
  let near = Math.max(0.01, distance * 0.05);
  let far = distance + 40;
  // 視点から見た板の上の範囲(視点が中心にないので、非対称の視錐台にする)
  let relative = new THREE.Vector3(eye.x, eye.y + 0.5, eye.z);
  let eyeU = relative.dot(new THREE.Vector3(right.x, right.y, right.z));
  let eyeV = relative.dot(new THREE.Vector3(up.x, up.y, up.z));
  let k = near / distance;
  propCamera.projectionMatrix.makePerspective(
    (left - eyeU) * k, (left + projection.width - eyeU) * k, (top - eyeV) * k, (top - projection.height - eyeV) * k, near, far);
  propCamera.projectionMatrixInverse.copy(propCamera.projectionMatrix).invert();

  model.light.position.set(light.x, light.y, light.z);
  webgl.render(model.scene, propCamera);

  if (target.width !== width || target.height !== height) [target.width, target.height] = [width, height];
  let context = target.getContext('2d');
  context.clearRect(0, 0, width, height);
  context.drawImage(webgl.domElement, 0, 0);
}

// 指定の角度から平行投影で描いて、コマの canvas に写す
function capture(model: LoadedModel, view: FigureView, target: HTMLCanvasElement, size: number, half: number) {
  let webgl = renderer;
  camera.left = camera.bottom = -half;
  camera.right = camera.top = half;
  camera.updateProjectionMatrix();

  let direction = new THREE.Vector3(view.direction.x, view.direction.y, view.direction.z).normalize();
  camera.position.copy(direction).multiplyScalar(model.height * Math.max(4, model.frame * 2));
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
