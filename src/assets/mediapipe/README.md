# 顔認識(MediaPipe Face Landmarker)

- `face_landmarker.task` … Google の公式配布物をそのまま置いています(float16 版)
  - 入手元: https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task
  - ライセンス: Apache License 2.0(BlazeFace / FaceMesh V2 / Blendshape V2 の各モデルカードに記載)
- `gesture_recognizer.task` … 手のジェスチャー認識(MediaPipe Gesture Recognizer)。同じく公式配布物をそのまま置いています(float16 版)
  - 入手元: https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task
  - ライセンス: Apache License 2.0(Google の説明ページからリンクされている配布カード https://huggingface.co/litert-community/MediaPipe-GestureRecognizer の記載)
  - SHA-256: `97952348cf6a6a4915c2ea1496b4b37ebabc50cbbf80571435643c455f2b0482`
- `wasm/` はビルド時に `@mediapipe/tasks-vision` から複製されます(angular.json)

`@mediapipe/tasks-vision` は **0.10.35 に固定**しています。1.0 以降は利用状況を Google に送信するためです。
版を上げるときは、`vision_bundle.mjs` に外部への送信先がないことを確認してください。
