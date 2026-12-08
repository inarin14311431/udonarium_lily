// ポーズを骨の回転にする(three.js を使う部分)。顔ウィンドウとコマで共通。
// 手首の位置を指定して、腕の曲がりはモデルの寸法から計算する。
import type { VRM, VRMHumanBoneName } from '@pixiv/three-vrm';
import * as THREE from 'three';
import { ArmPose, Direction, HandShape, PoseLayer } from './pose';

// 立ち姿の寸法(モデルの座標)
export interface Rig {
  height: number;
  head: THREE.Vector3;
  arms: { [side in 'left' | 'right']: { shoulder: THREE.Vector3, upper: number, lower: number } };
}

const SIDES = ['left', 'right'] as const;
const LONG_FINGERS = ['Index', 'Middle', 'Ring', 'Little'];
const SEGMENTS = ['Proximal', 'Intermediate', 'Distal'];
const THUMB = ['Metacarpal', 'Proximal', 'Distal'];
// 指の曲げ具合 [親指, 人差し指, 中指, 薬指, 小指]
const SHAPES: { [shape in HandShape]: number[] } = {
  open: [0, 0, 0, 0, 0],
  fist: [1, 1, 1, 1, 1],
  peace: [1, 0, 0, 1, 1],
  thumb: [-0.3, 1, 1, 1, 1], // 親指は負の値で反らせる
  point: [0.8, 0, 1, 1, 1],
};

const node = (vrm: VRM, name: string) => vrm.humanoid.getNormalizedBoneNode(name as VRMHumanBoneName);

export function buildRig(vrm: VRM, height: number): Rig {
  vrm.scene.updateMatrixWorld(true);
  let at = (name: string) => {
    let bone = vrm.humanoid.getRawBoneNode(name as VRMHumanBoneName);
    return bone ? vrm.scene.worldToLocal(bone.getWorldPosition(new THREE.Vector3())) : null;
  };
  let arm = (side: 'left' | 'right') => {
    let [shoulder, elbow, wrist] = [at(`${side}UpperArm`), at(`${side}LowerArm`), at(`${side}Hand`)];
    if (!shoulder || !elbow || !wrist) return null;
    return { shoulder: shoulder, upper: shoulder.distanceTo(elbow), lower: elbow.distanceTo(wrist) };
  };
  return { height: height, head: at('head'), arms: { left: arm('left'), right: arm('right') } };
}

// 腕・指・首を立ち姿に戻す。モデルは使い回すので、描くたびに当て直す
export function resetPose(vrm: VRM) {
  let down = vrm.meta.metaVersion === '0' ? 1 : -1;
  for (let side of SIDES) {
    let names = ['UpperArm', 'LowerArm', 'Hand', ...THUMB.map(part => 'Thumb' + part)];
    for (let finger of LONG_FINGERS) names.push(...SEGMENTS.map(segment => finger + segment));
    for (let name of names) node(vrm, side + name)?.quaternion.identity();
    node(vrm, `${side}UpperArm`)?.rotation.set(0, 0, (side === 'left' ? 1 : -1) * down * 1.25);
  }
  node(vrm, 'neck')?.quaternion.identity();
}

// rest の2つの向きを target の2つの向きに合わせる回転
function align(restMain: THREE.Vector3, restSide: THREE.Vector3, main: THREE.Vector3, side: THREE.Vector3): THREE.Quaternion {
  let basis = (a: THREE.Vector3, b: THREE.Vector3) => {
    let x = a.clone().normalize();
    let y = b.clone().addScaledVector(x, -b.dot(x));
    if (y.lengthSq() < 1e-6) y.set(0, 0, 1).addScaledVector(x, -x.z);
    y.normalize();
    return new THREE.Matrix4().makeBasis(x, y, new THREE.Vector3().crossVectors(x, y));
  };
  return new THREE.Quaternion().setFromRotationMatrix(basis(main, side).multiply(basis(restMain, restSide).transpose()));
}

function applyArm(vrm: VRM, rig: Rig, arm: ArmPose, weight: number, time: number) {
  let measure = rig.arms[arm.side];
  let upperNode = node(vrm, `${arm.side}UpperArm`);
  let lowerNode = node(vrm, `${arm.side}LowerArm`);
  let handNode = node(vrm, `${arm.side}Hand`);
  if (!measure || !upperNode || !lowerNode || !rig.head) return;

  let zero = vrm.meta.metaVersion === '0';
  let front = zero ? -1 : 1; // 0.x は前後左右が逆
  let outward = (arm.side === 'left' ? 1 : -1) * front;
  let vector = (d: Direction) => new THREE.Vector3(d[0] * outward, d[1], d[2] * front);

  let wrist: Direction = [...arm.wrist];
  if (arm.swing) wrist[arm.swing.axis] += arm.swing.size * Math.sin(time * arm.swing.speed * Math.PI * 2);
  let base = arm.from === 'head' ? rig.head.clone() : measure.shoulder.clone();
  // 顔を基準にするときは、その腕の側に寄せる
  let target = base.add(vector(wrist).multiplyScalar(rig.height));

  // 肩・ひじ・手首の三角形を解く
  let { shoulder, upper, lower } = measure;
  let reach = target.clone().sub(shoulder);
  let distance = THREE.MathUtils.clamp(reach.length(), Math.abs(upper - lower) + 0.001, upper + lower - 0.001);
  reach.normalize();
  let cos = THREE.MathUtils.clamp((upper * upper + distance * distance - lower * lower) / (2 * upper * distance), -1, 1);
  let pole = vector(arm.elbow);
  pole.addScaledVector(reach, -pole.dot(reach)).normalize();
  let elbow = shoulder.clone().addScaledVector(reach, upper * cos).addScaledVector(pole, upper * Math.sqrt(1 - cos * cos));
  let upperDirection = elbow.clone().sub(shoulder).normalize();
  let lowerDirection = shoulder.clone().addScaledVector(reach, distance).sub(elbow).normalize();

  let along = new THREE.Vector3(outward, 0, 0); // T ポーズの腕の向き
  let down = new THREE.Vector3(0, -1, 0);       // T ポーズの手のひらの向き
  let palm = vector(arm.palm);
  let upperTurn = align(along, new THREE.Vector3(0, 0, front), upperDirection, lowerDirection);
  let lowerTurn = align(along, down, lowerDirection, palm);
  let handTurn = align(along, down, vector(arm.fingers), palm);

  upperNode.quaternion.slerp(upperTurn, weight);
  lowerNode.quaternion.slerp(upperTurn.clone().invert().multiply(lowerTurn), weight);
  handNode?.quaternion.slerp(lowerTurn.clone().invert().multiply(handTurn), weight);

  let curls = SHAPES[arm.hand];
  let turn = (name: string, x: number, y: number, z: number) => {
    node(vrm, arm.side + name)?.quaternion.slerp(new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z)), weight);
  };
  LONG_FINGERS.forEach((finger, index) => {
    let curl = curls[index + 1];
    // ピースは人差し指と中指を開く
    let spread = arm.hand === 'peace' && index < 2 ? (index === 0 ? -0.18 : 0.1) * outward * front : 0;
    SEGMENTS.forEach((segment, joint) => turn(finger + segment, 0, joint === 0 ? spread : 0, -outward * curl * [1.4, 1.6, 1.2][joint]));
  });
  THUMB.forEach((part, joint) => turn('Thumb' + part, 0, outward * front * curls[0] * [0.5, 0.7, 0.8][joint], -outward * curls[0] * 0.15));
}

export function applyPose(vrm: VRM, rig: Rig, layers: PoseLayer[]) {
  for (let layer of layers) {
    for (let arm of layer.pose.arms) applyArm(vrm, rig, arm, layer.weight, layer.time);
  }
}
