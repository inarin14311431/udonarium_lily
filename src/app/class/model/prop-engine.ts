// 置物(骨や表情のない GLB)の読み込み(three.js を使う部分)
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

export interface PropShape {
  scene: THREE.Scene;
  pivot: THREE.Group;   // 体の中心。傾き(roll)はここを回す
  content: THREE.Group; // 向きの補正(縦軸まわり)はここを回す
  light: THREE.DirectionalLight;
  frame: number;        // 描く正方形の一辺 / 高さ(横長でも切れない大きさ)
  width: number;        // 横幅 / 高さ
  depth: number;        // 奥行き / 高さ
  top: number;          // 上の面の位置(底面が -0.5)
}

const MAX_FRAME = 6;

// 作ったツールによって大きさや原点がばらばらなので、外接箱を測って
// 高さ1・底面の中心が(0, -0.5, 0)になるようにそろえる
export async function parseProp(data: ArrayBuffer): Promise<PropShape> {
  let loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  let gltf = await loader.parseAsync(data, '');
  let model = gltf.scene;
  model.updateMatrixWorld(true);
  let box = new THREE.Box3().setFromObject(model, true);
  if (box.isEmpty()) throw new Error('形がありません');
  let size = box.getSize(new THREE.Vector3());
  let center = box.getCenter(new THREE.Vector3());
  let height = Math.max(size.y, Math.max(size.x, size.z) / MAX_FRAME, 1e-6);

  let fit = new THREE.Group();
  fit.scale.setScalar(1 / height);
  fit.position.set(-center.x / height, -box.min.y / height - 0.5, -center.z / height);
  fit.add(model);
  model.traverse(object => {
    object.frustumCulled = false;
    let material = (object as THREE.Mesh).material;
    for (let item of Array.isArray(material) ? material : [material]) {
      // 真上から見たときに白っぽくならないように、映り込みは控えめにする
      if (item) (item as THREE.MeshStandardMaterial).envMapIntensity = 0.6;
    }
  });

  let content = new THREE.Group();
  content.add(fit);
  let pivot = new THREE.Group();
  pivot.add(content);
  let scene = new THREE.Scene();
  scene.add(pivot);
  scene.add(new THREE.AmbientLight(0xffffff, 0.4));
  let light = new THREE.DirectionalLight(0xffffff, Math.PI * 0.45);
  scene.add(light);

  let width = size.x / height;
  let depth = size.z / height;
  let frame = Math.min(MAX_FRAME, Math.max(1.15, Math.hypot(width, 1, depth) * 1.04));
  return { scene: scene, pivot: pivot, content: content, light: light, frame: frame, width: width, depth: depth, top: size.y / height - 0.5 };
}
