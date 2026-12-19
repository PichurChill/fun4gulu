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

// The vendored SDK temporarily uses window.ModuleFactory during WASM initialization.
// A retry must not start a second factory until the abandoned one has unwound.
let factoryIdle: Promise<void> = Promise.resolve()

/** Same-origin inference assets only. Fetch the task while the SDK downloads/starts WASM. */
export async function createPianoHandTracker(signal: AbortSignal): Promise<HandDetector> {
  const root = new URL(import.meta.env.BASE_URL, location.href)
  const wasm = new URL('models/pose-landmarker/', root).href
  // An absolute URL also keeps Vite dev from treating a public file as a source import (?import).
  const entry = new URL('vision_bundle.mjs', wasm).href
  const task = new URL('models/hand-landmarker/hand-landmarker-v1.task', root).href
  // Start fetching (and draining) now. The SDK consumes this readable only after WASM is ready.
  // Its modelAssetPath option would start this ~8 MB transfer after the ~15 MB WASM finishes.
  const model = new ReadableStream<Uint8Array>({
    start(controller) {
      void fetch(task, { signal })
        .then(async (response) => {
          if (!response.ok || response.headers.get('content-type')?.includes('text/html'))
            throw new Error(`无法读取手部识别模型（HTTP ${response.status}）。`)
          const bytes = new Uint8Array(await response.arrayBuffer())
          if (!bytes.length) throw new Error('手部识别模型文件为空。')
          controller.enqueue(bytes)
          controller.close()
        })
        .catch((error: unknown) => controller.error(error))
    },
  })
  const vision = (await import(/* @vite-ignore */ entry)) as VisionModule
  const fileset = await vision.FilesetResolver.forVisionTasks(wasm.replace(/\/$/, ''))
  const factory = factoryIdle.then(() => {
    signal.throwIfAborted()
    return vision.HandLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetBuffer: model.getReader(), delegate: 'CPU' },
      runningMode: 'VIDEO',
      numHands: 2,
      minHandDetectionConfidence: 0.5,
      minHandPresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    })
  })
  factoryIdle = factory.then(
    () => undefined,
    () => undefined,
  )
  return factory
}
