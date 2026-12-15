// TypeScript 4.6 の標準定義にない型。@mediapipe/tasks-vision の型定義が参照する
interface OffscreenCanvas extends EventTarget { width: number; height: number; }
interface OffscreenCanvasRenderingContext2D { readonly canvas: OffscreenCanvas; }
