// 顔ウィンドウの描画。WebGL の描画器はウィンドウを閉じると捨てる。
import * as THREE from 'three';
import { Blocking, mixTracked } from './face-mix';
import { FaceMotion } from './face-motion';
import type { LoadedModel } from './model-engine';
import type { PoseLayer } from './pose';
import { applyPose, resetPose } from './pose-engine';

export interface FaceFrame {
  time: number;     // 秒
  delta: number;    // 前の描画からの秒
  expressions: { [name: string]: number }; // 手動で選んだ表情
  motion: FaceMotion;
  zoom: number;     // 0: 顔だけ 〜 1: 胸まで
  tracked: boolean; // motion がカメラの値かどうか
  poses: PoseLayer[];
}

const FOV = 18;
const RAD = Math.PI / 180;

let renderer: THREE.WebGLRenderer = null;
let camera: THREE.PerspectiveCamera = null;

function getRenderer(width: number, height: number): THREE.WebGLRenderer {
  if (!renderer) {
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    renderer.setPixelRatio(1);
    renderer.setSize(width, height, false);
    renderer.setScissorTest(true);
    renderer.domElement.addEventListener('webglcontextlost', event => event.preventDefault());
    camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 100);
  }
  // 大きい窓に合わせて広げるだけにして、窓ごとに作り直さない
  let canvas = renderer.domElement;
  if (canvas.width < width || canvas.height < height) {
    renderer.setSize(Math.max(canvas.width, width), Math.max(canvas.height, height), false);
  }
  return renderer;
}

export function releaseFaceRenderer() {
  if (!renderer) return;
  renderer.dispose();
  renderer.forceContextLoss();
  renderer = null;
}

// 検証用: GPU に載っている数(描画器がなければ null)
export function faceRendererMemory(): { geometries: number, textures: number } {
  return renderer ? { ...renderer.info.memory } : null;
}

// モデル側の「この表情の間はまばたき・口・目線を止める」設定。元の値を覚えておく
const originalOverrides = new WeakMap<object, [any, any, any]>();

// カメラで動かす間はこの設定を外して、mixTracked の規則で弱める(VRM ファイルは変えない)
function setOverrides(expression: any, tracked: boolean) {
  if (!originalOverrides.has(expression)) {
    originalOverrides.set(expression, [expression.overrideBlink, expression.overrideMouth, expression.overrideLookAt]);
  }
  let [blink, mouth, lookAt] = tracked ? ['none', 'none', 'none'] : originalOverrides.get(expression);
  expression.overrideBlink = blink;
  expression.overrideMouth = mouth;
  expression.overrideLookAt = lookAt;
}

function pose(model: LoadedModel, frame: FaceFrame) {
  let vrm = model.vrm;
  let motion = frame.motion;
  let manual = frame.expressions;
  vrm.expressionManager?.expressions.forEach(expression => setOverrides(expression, frame.tracked));
  if (frame.tracked && vrm.expressionManager) {
    let manager = vrm.expressionManager;
    let blocking = (name: string): Blocking => {
      let original = originalOverrides.get(manager.getExpression(name) as object);
      return { blink: !!original && original[0] !== 'none', mouth: !!original && original[1] !== 'none' };
    };
    ({ manual, motion } = mixTracked(manual, motion, name => !!manager.getExpression(name), blocking));
  }
  let sign = vrm.meta.metaVersion === '0' ? -1 : 1; // VRM 0.x は骨の x・z の向きが逆

  resetPose(vrm);
  applyPose(vrm, model.rig, frame.poses);
  let breath = Math.sin(frame.time * 1.7);
  let spine = vrm.humanoid.getNormalizedBoneNode('spine');
  let chest = vrm.humanoid.getNormalizedBoneNode('chest');
  if (spine) spine.rotation.x = sign * breath * 0.6 * RAD;
  if (chest) chest.rotation.x = sign * breath * 0.7 * RAD;
  let head = vrm.humanoid.getNormalizedBoneNode('head');
  if (head) head.rotation.set(sign * motion.headPitch * RAD, motion.headYaw * RAD, -sign * motion.headRoll * RAD, 'YXZ');

  let manager = vrm.expressionManager;
  if (manager) {
    manager.resetValues();
    let add = (name: string, weight: number) => {
      if (0 < weight) manager.setValue(name, Math.min(1, (manager.getValue(name) || 0) + weight));
    };
    for (let name of Object.keys(manual)) add(name, manual[name]);
    for (let name of Object.keys(motion.expressions)) add(name, motion.expressions[name]);
    if (motion.blinkLeft === motion.blinkRight) {
      add('blink', motion.blinkLeft);
    } else {
      add('blinkLeft', motion.blinkLeft);
      add('blinkRight', motion.blinkRight);
    }
  }
  if (vrm.lookAt) {
    vrm.lookAt.yaw = motion.eyeYaw;
    vrm.lookAt.pitch = motion.eyePitch;
  }

  vrm.humanoid.update();
  vrm.lookAt?.update(frame.delta);
  manager?.update();
  vrm.nodeConstraintManager?.update();
  vrm.springBoneManager?.update(Math.min(frame.delta, 1 / 20));
  vrm.materials?.forEach((material: any) => material.update?.(frame.delta));
}

export function renderFace(model: LoadedModel, frame: FaceFrame, target: HTMLCanvasElement) {
  let width = target.width;
  let height = target.height;
  let webgl = getRenderer(width, height);
  pose(model, frame);

  // 頭の骨の高さから構図を決める
  let size = model.height;
  let viewHeight = THREE.MathUtils.lerp(size * 0.2, size * 0.36, frame.zoom);
  let centerY = model.headY + THREE.MathUtils.lerp(size * 0.045, -size * 0.025, frame.zoom);
  // ポーズの間は、手が入るように胸から上まで広げる
  let posing = Math.min(1, frame.poses.reduce((sum, layer) => sum + layer.weight, 0));
  viewHeight = THREE.MathUtils.lerp(viewHeight, Math.max(viewHeight, size * 0.44), posing);
  centerY = THREE.MathUtils.lerp(centerY, model.headY - size * 0.045, posing);
  let aspect = width / height;
  if (aspect < 0.8) viewHeight *= 0.8 / aspect; // 縦長の窓でも横が切れないようにする
  camera.aspect = aspect;
  camera.updateProjectionMatrix();
  camera.position.set(0, centerY, viewHeight / 2 / Math.tan(FOV * RAD / 2));
  camera.lookAt(0, centerY, 0);
  model.light.position.set(0.25, 0.6, 1).normalize();
  model.pivot.rotation.z = 0;

  webgl.setViewport(0, 0, width, height);
  webgl.setScissor(0, 0, width, height);
  webgl.clear();
  webgl.render(model.scene, camera);

  let context = target.getContext('2d');
  context.clearRect(0, 0, width, height);
  // WebGL は左下が原点なので、描いた範囲は下側にある
  context.drawImage(webgl.domElement, 0, webgl.domElement.height - height, width, height, 0, 0, width, height);
}
