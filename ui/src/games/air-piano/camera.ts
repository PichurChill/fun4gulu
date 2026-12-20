import { createBandTracker, type BandDetector } from './runtime'
import type { TrackedHand } from './piano-fingers'
import { readBody, type Body } from './body'

export interface BandFrame {
  bodies: Body[]
  hands: TrackedHand[]
  time: number
}
export type CameraStage = 'permission' | 'video' | 'model' | 'first-frame'

const deadlines = { permission: 45_000, video: 10_000, model: 45_000, 'first-frame': 7_000 }
const timeouts: Record<CameraStage, string> = {
  permission: '还没有收到摄像头权限。请在浏览器允许后重试。',
  video: '摄像头没有输出画面。请关闭占用它的应用后重试。',
  model: '动作识别模型加载超时。请检查网络后重试，仍卡住可刷新页面。',
  'first-frame': '摄像头没有可识别的视频帧。请重新开启摄像头。',
}
export class CameraStartError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CameraStartError'
  }
}

/** A browser permission prompt/decoder/WASM init can outlive its UI. Late resources still close. */
function waitForStep<T>(
  task: Promise<T>,
  stage: CameraStage,
  signal: AbortSignal,
  disposeLate?: (value: T) => void,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false
    const finish = () => {
      if (settled) return false
      settled = true
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
      return true
    }
    const abort = () => {
      if (finish()) reject(signal.reason)
    }
    const timer = setTimeout(() => {
      if (finish()) reject(new CameraStartError(timeouts[stage]))
    }, deadlines[stage])
    signal.addEventListener('abort', abort, { once: true })
    if (signal.aborted) abort()
    void task.then(
      (value) => {
        if (finish()) resolve(value)
        else disposeLate?.(value)
      },
      (error: unknown) => {
        if (finish()) reject(error)
      },
    )
  })
}

const closeStream = (stream: MediaStream) => {
  for (const track of stream.getTracks()) {
    track.onended = null
    track.stop()
  }
}

/** The existing same-origin MediaPipe runtime runs inference on the device. No upload/recording. */
export class PianoCamera {
  private stream?: MediaStream
  private detector?: BandDetector
  private cancelFrame?: () => void
  private watchdog?: ReturnType<typeof setTimeout>
  private attempt?: AbortController
  private video?: HTMLVideoElement

  constructor(private readonly loadDetector = createBandTracker) {}

  async start(
    video: HTMLVideoElement,
    onFrame: (frame: BandFrame) => void,
    onError: (error: unknown) => void,
    onStage: (stage: CameraStage) => void,
  ) {
    this.stop()
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      throw new CameraStartError('摄像头需要 HTTPS 或本机 localhost。也可以直接点乐器演奏。')
    }
    const attempt = (this.attempt = new AbortController())
    const signal = attempt.signal
    const fail = (error: unknown) => {
      if (this.attempt !== attempt) return
      this.stop()
      onError(error)
    }
    const openVideo = async () => {
      onStage('permission')
      const stream = await waitForStep(
        navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: 640, height: 480, frameRate: { ideal: 30, max: 30 } },
          audio: false,
        }),
        'permission',
        signal,
        closeStream,
      )
      if (signal.aborted) {
        closeStream(stream)
        signal.throwIfAborted()
      }
      this.stream = stream
      const track = stream.getVideoTracks()[0]
      const disconnected = () => new CameraStartError('摄像头已经断开，请重新开启。')
      if (!track || track.readyState !== 'live') throw disconnected()
      track.onended = () => fail(disconnected())
      this.video = video
      video.muted = true
      video.srcObject = stream
      onStage('video')
      await waitForStep(video.play(), 'video', signal)
      signal.throwIfAborted()
      onStage('model')
    }
    try {
      // Request permission synchronously from the click, and warm the model while it is pending.
      const videoReady = openVideo()
      const modelReady = waitForStep(this.loadDetector(signal), 'model', signal, (detector) =>
        detector.close(),
      ).then((detector) => {
        if (signal.aborted) {
          detector.close()
          signal.throwIfAborted()
        }
        this.detector = detector
        return detector
      })
      const [, detector] = await Promise.all([videoReady, modelReady])
      signal.throwIfAborted()
      onStage('first-frame')
      let lastFrame = -1
      let lastFreshFrame = 0
      let first = true
      let reportedStall = false
      const firstFrame = new Promise<void>((resolve, reject) => {
        const checkStall = () => {
          const now = performance.now()
          if (signal.aborted) return
          if (now - lastFreshFrame > deadlines['first-frame']) {
            fail(new CameraStartError('摄像头画面已停止更新，请重新开启摄像头。'))
            return
          }
          if (!reportedStall && now - lastFreshFrame >= 250) {
            reportedStall = true
            onFrame({ hands: [], bodies: [], time: now })
          }
          if (!signal.aborted) this.watchdog = setTimeout(checkStall, 250)
        }
        const detect = (now: number, frameId: number) => {
          if (signal.aborted) return
          try {
            if (
              video.readyState >= 2 &&
              video.videoWidth > 0 &&
              video.videoHeight > 0 &&
              frameId !== lastFrame
            ) {
              lastFrame = frameId
              lastFreshFrame = performance.now()
              reportedStall = false
              const result = detector.detectForVideo(video, now)
              const aspect = video.videoWidth / video.videoHeight
              const bodies = result.poses
                .map((points) => readBody(points, aspect))
                .filter((body) => body !== undefined)
              const hands: TrackedHand[] = []
              result.landmarks.forEach((points, i) => {
                const label = result.handedness[i]?.[0]
                if (
                  !label ||
                  label.score < 0.6 ||
                  (label.categoryName !== 'Left' && label.categoryName !== 'Right') ||
                  points.length !== 21
                )
                  return
                hands.push({
                  handedness: label.categoryName,
                  points: points.map(({ x, y, z }) => ({ x: 1 - x, y, z })),
                  world: result.worldLandmarks?.[i],
                  aspect,
                })
              })
              onFrame({ hands, bodies, time: now })
              if (first) {
                first = false
                resolve()
                if (!signal.aborted) this.watchdog = setTimeout(checkStall, 250)
              }
            }
            if (!signal.aborted) schedule()
          } catch (error) {
            if (first) reject(error)
            else fail(error)
          }
        }
        // Process each newly displayed camera frame. Request the next callback only
        // after synchronous inference so slow devices neither queue nor replay frames.
        // rAF is the existing path for browsers without a video-frame callback.
        const schedule = () => {
          if (typeof video.requestVideoFrameCallback === 'function') {
            // Live streams can keep mediaTime at zero while presenting new camera frames.
            const id = video.requestVideoFrameCallback((now, frame) =>
              detect(now, frame.presentedFrames),
            )
            this.cancelFrame = () => video.cancelVideoFrameCallback(id)
          } else {
            const id = requestAnimationFrame((now) => detect(now, video.currentTime))
            this.cancelFrame = () => cancelAnimationFrame(id)
          }
        }
        schedule()
      })
      await waitForStep(firstFrame, 'first-frame', signal)
      return !signal.aborted
    } catch (error) {
      if (this.attempt !== attempt) return false
      this.stop()
      throw error
    }
  }

  stop() {
    const attempt = this.attempt
    this.attempt = undefined
    attempt?.abort()
    this.cancelFrame?.()
    this.cancelFrame = undefined
    clearTimeout(this.watchdog)
    this.watchdog = undefined
    if (this.stream) closeStream(this.stream)
    this.stream = undefined
    if (this.video) {
      this.video.pause()
      this.video.srcObject = null
    }
    this.video = undefined
    const detector = this.detector
    this.detector = undefined
    detector?.close()
  }
}
