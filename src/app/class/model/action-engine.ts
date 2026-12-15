// VRMA を読み込んで骨と表情に当てる(three.js を使う部分)。
// モデルは使い回すので、再生位置を指定して毎回当て直す(AnimationMixer は使わない)。
import type { VRM } from '@pixiv/three-vrm';
import {
  createVRMAnimationExpressionTracks, createVRMAnimationHumanoidTracks, VRMAnimation, VRMAnimationLoaderPlugin
} from '@pixiv/three-vrm-animation';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { ActionLayer } from './action';

export async function parseAnimation(data: ArrayBuffer): Promise<VRMAnimation> {
  let loader = new GLTFLoader();
  loader.register(parser => new VRMAnimationLoaderPlugin(parser));
  let gltf = await loader.parseAsync(data, '');
  let animation = gltf.userData['vrmAnimations']?.[0] as VRMAnimation;
  if (!animation) throw new Error('VRMA ではありません');
  return animation;
}

interface Bound {
  rotations: [THREE.Object3D, THREE.Interpolant][];
  hips: [THREE.Object3D, THREE.Interpolant];
  expressions: [string, THREE.Interpolant][];
}

// モーションをモデルの体格と骨の名前に合わせる(モデルごとに1回)
const bindings = new WeakMap<VRM, WeakMap<VRMAnimation, Bound>>();

function bind(vrm: VRM, animation: VRMAnimation): Bound {
  let byAnimation = bindings.get(vrm);
  if (!byAnimation) bindings.set(vrm, byAnimation = new WeakMap());
  let bound = byAnimation.get(animation);
  if (bound) return bound;

  let humanoid = createVRMAnimationHumanoidTracks(animation, vrm.humanoid, vrm.meta.metaVersion);
  let interpolant = (track: THREE.KeyframeTrack) => (track as any).createInterpolant() as THREE.Interpolant;
  let node = (name: string) => vrm.humanoid.getNormalizedBoneNode(name as any);
  let hipsTrack = humanoid.translation.get('hips');
  bound = {
    rotations: Array.from(humanoid.rotation, ([name, track]) => [node(name), interpolant(track)] as [THREE.Object3D, THREE.Interpolant]),
    hips: hipsTrack ? [node('hips'), interpolant(hipsTrack)] : null,
    expressions: [],
  };
  if (vrm.expressionManager) {
    // そのモデルにない表情名は、ここで除かれる
    let tracks = createVRMAnimationExpressionTracks(animation, vrm.expressionManager);
    for (let map of [tracks.preset, tracks.custom]) {
      map.forEach((track, name) => bound.expressions.push([name, interpolant(track)]));
    }
  }
  byAnimation.set(animation, bound);
  return bound;
}

const rotation = new THREE.Quaternion();
const position = new THREE.Vector3();

// 今の姿勢から weight の割合でアクションの姿勢に寄せる。inPlace なら水平の移動はしない(コマ用)
export function applyActionBones(vrm: VRM, layers: ActionLayer[], inPlace: boolean) {
  for (let layer of layers) {
    let bound = bind(vrm, layer.data.animation);
    for (let [node, curve] of bound.rotations) {
      node.quaternion.slerp(rotation.fromArray(curve.evaluate(layer.time)), layer.weight);
    }
    if (bound.hips) {
      let [node, curve] = bound.hips;
      position.fromArray(curve.evaluate(layer.time));
      if (inPlace) {
        let rest = vrm.humanoid.normalizedRestPose.hips.position;
        position.x = rest[0];
        position.z = rest[2];
      }
      node.position.lerp(position, layer.weight);
    }
  }
}

// アクションが動かす表情の、いまの値と効き具合
export function actionExpressions(vrm: VRM, layers: ActionLayer[]): Map<string, { value: number, weight: number }> {
  let result = new Map<string, { value: number, weight: number }>();
  for (let layer of layers) {
    for (let [name, curve] of bind(vrm, layer.data.animation).expressions) {
      let previous = result.get(name) || { value: 0, weight: 0 };
      let value = curve.evaluate(layer.time)[0];
      result.set(name, {
        value: previous.value + (value - previous.value) * layer.weight,
        weight: previous.weight + (1 - previous.weight) * layer.weight,
      });
    }
  }
  return result;
}
