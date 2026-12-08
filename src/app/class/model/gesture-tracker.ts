/// <reference path="./mediapipe-types.d.ts" />
// MediaPipe Gesture Recognizer。ジェスチャー認識を使う人だけが読み込む(face-tracker と同じ部品を使う)。
// 認識は端末の中で行い、部品もモデルもこのサイトから配信する。
import { FilesetResolver, GestureRecognizer } from '@mediapipe/tasks-vision';

const MIN_SCORE = 0.65; // これより自信のないものは無視する

export interface GestureTracker {
  delegate: 'GPU' | 'CPU';
  // ジェスチャー名('Victory' など)。手がない・どれでもないときは ''
  detect(source: HTMLVideoElement | HTMLCanvasElement, time: number): string;
  close(): void;
}

export async function createGestureTracker(): Promise<GestureTracker> {
  let base = new URL('assets/mediapipe/', document.baseURI).href;
  let fileset = await FilesetResolver.forVisionTasks(base + 'wasm');
  let create = (delegate: 'GPU' | 'CPU') => GestureRecognizer.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: base + 'gesture_recognizer.task', delegate: delegate },
    runningMode: 'VIDEO',
    numHands: 1,
  });

  let delegate: 'GPU' | 'CPU' = 'GPU';
  let recognizer: GestureRecognizer;
  try {
    recognizer = await create(delegate);
  } catch (e) {
    console.warn(e);
    delegate = 'CPU';
    recognizer = await create(delegate);
  }

  return {
    delegate: delegate,
    detect(source, time) {
      let gesture = recognizer.recognizeForVideo(source, time).gestures?.[0]?.[0];
      return gesture && MIN_SCORE <= gesture.score && gesture.categoryName !== 'None' ? gesture.categoryName : '';
    },
    close() {
      recognizer.close();
    },
  };
}
