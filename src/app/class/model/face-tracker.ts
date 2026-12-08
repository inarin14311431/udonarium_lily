/// <reference path="./mediapipe-types.d.ts" />
// MediaPipe Face Landmarker。カメラを使う人だけが読み込む(import() で分割される)。
// 認識は端末の中で行い、部品もモデルもこのサイトから配信する。
// 0.10.35 より新しい版は利用状況を外部へ送るので、版を上げない(assets/mediapipe/README.md)。
import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import { FaceReading, readHeadAngles } from './face-tracking-map';

export interface FaceTracker {
  delegate: 'GPU' | 'CPU';
  detect(source: HTMLVideoElement | HTMLCanvasElement, time: number): FaceReading;
  close(): void;
}

export async function createFaceTracker(): Promise<FaceTracker> {
  let base = new URL('assets/mediapipe/', document.baseURI).href;
  let fileset = await FilesetResolver.forVisionTasks(base + 'wasm');
  let create = (delegate: 'GPU' | 'CPU') => FaceLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: base + 'face_landmarker.task', delegate: delegate },
    runningMode: 'VIDEO',
    numFaces: 1,
    outputFaceBlendshapes: true,
    outputFacialTransformationMatrixes: true,
  });

  let delegate: 'GPU' | 'CPU' = 'GPU';
  let landmarker: FaceLandmarker;
  try {
    landmarker = await create(delegate);
  } catch (e) {
    console.warn(e);
    delegate = 'CPU';
    landmarker = await create(delegate);
  }

  return {
    delegate: delegate,
    // 顔が見つからなければ null
    detect(source, time) {
      let result = landmarker.detectForVideo(source, time);
      let categories = result.faceBlendshapes?.[0]?.categories;
      let matrix = result.facialTransformationMatrixes?.[0]?.data;
      if (!categories || !matrix) return null;
      let shapes: { [name: string]: number } = {};
      for (let category of categories) shapes[category.categoryName] = category.score;
      return { shapes: shapes, ...readHeadAngles(matrix) };
    },
    close() {
      landmarker.close();
    },
  };
}
