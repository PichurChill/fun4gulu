interface HandResult {
  landmarks: { x: number; y: number; z: number }[][]
  handedness: { categoryName: string; score: number }[][]
  worldLandmarks?: { x: number; y: number; z: number }[][]
}
export interface HandDetector {
  detectForVideo(video: HTMLVideoElement, timestamp: number): HandResult
  close(): void
}
interface VisionModule {
  FilesetResolver: { forVisionTasks(path: string): Promise<unknown> }
  HandLandmarker: {
    createFromOptions(fileset: unknown, options: Record<string, unknown>): Promise<HandDetector>
  }
}

/** Reuse the repository's vendored SDK/wasm/task, not a CDN or frame-upload service. */
export async function createPianoHandTracker(): Promise<HandDetector> {
  const root = new URL(import.meta.env.BASE_URL, location.href)
  const wasm = new URL('models/pose-landmarker/', root).href
  // An absolute URL also keeps Vite dev from treating a public file as a source import (?import).
  const entry = new URL('vision_bundle.mjs', wasm).href
  const vision = (await import(/* @vite-ignore */ entry)) as VisionModule
  const fileset = await vision.FilesetResolver.forVisionTasks(wasm.replace(/\/$/, ''))
  return vision.HandLandmarker.createFromOptions(fileset, {
    baseOptions: {
      modelAssetPath: new URL('models/hand-landmarker/hand-landmarker-v1.task', root).href,
      delegate: 'CPU',
    },
    runningMode: 'VIDEO',
    numHands: 2,
    minHandDetectionConfidence: 0.5,
    minHandPresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
  })
}
