import assert from 'node:assert/strict'
import test from 'node:test'
import { createJiti } from 'jiti'
import type { CameraStage, HandFrame } from '../src/games/air-piano/camera.ts'
import type { HandDetector } from '../src/games/air-piano/runtime.ts'

const { PianoCamera } = createJiti(import.meta.url)(
  '../src/games/air-piano/camera.ts',
) as typeof import('../src/games/air-piano/camera.ts')

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

function rig(videoFrameCallbacks = false) {
  const previous = new Map<string, PropertyDescriptor | undefined>()
  const rAF = new Map<number, FrameRequestCallback>()
  const videoFrames = new Map<number, VideoFrameRequestCallback>()
  let clock = 0
  let rafId = 0
  const override = (key: string, value: unknown) => {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  }
  const media = deferred<MediaStream>()
  const model = deferred<HandDetector>()
  const playback = deferred<void>()
  const errors: unknown[] = []
  const frames: HandFrame[] = []
  const stages: CameraStage[] = []
  let detectorClosed = 0
  let detectorStarted = 0
  let videoRequests = 0
  let mutedRequests = 0
  let requestedRate: ConstrainDouble | undefined
  let receivedSignal: AbortSignal | undefined
  const track = {
    readyState: 'live',
    onended: null as ((e?: Event) => void) | null,
    stop() {
      this.readyState = 'ended'
    },
  }
  const stream = {
    getTracks: () => [track],
    getVideoTracks: () => [track],
  } as unknown as MediaStream
  const video = {
    srcObject: null,
    currentTime: 0,
    videoWidth: 640,
    videoHeight: 480,
    readyState: 1,
    muted: false,
    play: () => playback.promise,
    pause() {},
    ...(videoFrameCallbacks
      ? {
          requestVideoFrameCallback(cb: VideoFrameRequestCallback) {
            const id = ++rafId
            videoFrames.set(id, cb)
            return id
          },
          cancelVideoFrameCallback(id: number) {
            videoFrames.delete(id)
          },
        }
      : {}),
  }
  const detector = {
    detectForVideo: () => ({ landmarks: [], handedness: [] }),
    close() {
      detectorClosed++
    },
  }
  override('window', { isSecureContext: true })
  override('performance', { now: () => clock })
  override('navigator', {
    mediaDevices: {
      getUserMedia: (constraints: MediaStreamConstraints) => {
        videoRequests++
        if (constraints.audio === false) mutedRequests++
        if (typeof constraints.video === 'object') requestedRate = constraints.video.frameRate
        return media.promise
      },
    },
  })
  override('requestAnimationFrame', (cb: FrameRequestCallback) => {
    const id = ++rafId
    rAF.set(id, cb)
    return id
  })
  override('cancelAnimationFrame', (id: number) => rAF.delete(id))
  const camera = new PianoCamera((signal) => {
    detectorStarted++
    receivedSignal = signal
    return model.promise
  })
  const start = () =>
    camera.start(
      video as unknown as HTMLVideoElement,
      (frame) => frames.push(frame),
      (error) => errors.push(error),
      (stage) => stages.push(stage),
    )
  return {
    camera,
    media,
    playback,
    model,
    stream,
    track,
    detector,
    video,
    start,
    stages,
    frames,
    errors,
    get detectorStarted() {
      return detectorStarted
    },
    get detectorClosed() {
      return detectorClosed
    },
    get receivedSignal() {
      return receivedSignal
    },
    get videoRequests() {
      return videoRequests
    },
    get mutedRequests() {
      return mutedRequests
    },
    get requestedRate() {
      return requestedRate
    },
    get queuedFrames() {
      return rAF.size
    },
    get queuedVideoFrames() {
      return videoFrames.size
    },
    setClock(time: number) {
      clock = time
    },
    present(now: number, mediaTime: number) {
      clock = now
      for (const [id, cb] of [...videoFrames]) {
        videoFrames.delete(id)
        cb(now, { mediaTime } as VideoFrameCallbackMetadata)
      }
    },
    async flush() {
      for (let i = 0; i < 10; i++) await Promise.resolve()
    },
    draw(now: number) {
      clock = now
      for (const [id, render] of [...rAF]) {
        rAF.delete(id)
        render(now)
      }
    },
    dispose() {
      camera.stop()
      for (const [key, descriptor] of previous) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor)
        else Reflect.deleteProperty(globalThis, key)
      }
    },
  }
}

test('models start in parallel with the permission prompt and video previews before model readiness', async () => {
  const r = rig()
  try {
    const started = r.start()
    assert.deepEqual(r.stages, ['permission'])
    assert.equal(r.videoRequests, 1)
    assert.equal(r.mutedRequests, 1)
    assert.equal(r.detectorStarted, 1)
    r.media.resolve(r.stream)
    r.playback.resolve()
    await r.flush()
    assert.equal(r.video.srcObject, r.stream)
    assert.ok(r.video.muted)
    assert.deepEqual(r.stages, ['permission', 'video', 'model'])
    assert.equal(r.queuedFrames, 0)
    r.model.resolve(r.detector)
    await r.flush()
    assert.equal(r.stages.at(-1), 'first-frame')
    r.draw(40)
    assert.equal(r.frames.length, 0)
    r.video.readyState = 4
    r.draw(80)
    assert.equal(await started, true)
    assert.equal(r.frames.length, 1)
    r.camera.stop()
    assert.equal(r.track.readyState, 'ended')
    assert.equal(r.detectorClosed, 1)
    assert.equal(r.video.srcObject, null)
    assert.equal(r.queuedFrames, 0)
  } finally {
    r.dispose()
  }
})

test('cancelling a pending permission and model disposes both late results', async () => {
  const r = rig()
  try {
    const started = r.start()
    r.camera.stop()
    assert.equal(await started, false)
    assert.equal(r.receivedSignal?.aborted, true)
    r.media.resolve(r.stream)
    r.model.resolve(r.detector)
    await r.flush()
    assert.equal(r.detectorClosed, 1)
    assert.equal(r.track.readyState, 'ended')
    assert.equal(r.video.srcObject, null)
    assert.deepEqual(r.stages, ['permission'])
    assert.deepEqual(r.errors, [])
  } finally {
    r.dispose()
  }
})

test('model timeout closes the preview stream and clears loading, even if SDK returns later', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const r = rig()
  try {
    const started = r.start()
    r.media.resolve(r.stream)
    r.playback.resolve()
    await r.flush()
    assert.equal(r.stages.at(-1), 'model')
    const failure = assert.rejects(started, /模型加载超时/)
    t.mock.timers.tick(45_000)
    await failure
    assert.equal(r.track.readyState, 'ended')
    assert.equal(r.video.srcObject, null)
    assert.equal(r.receivedSignal?.aborted, true)
    r.model.resolve(r.detector)
    await r.flush()
    assert.equal(r.detectorClosed, 1)
  } finally {
    r.dispose()
  }
})

test('model success without a first video frame times out rather than reporting camera ready', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const r = rig()
  try {
    const started = r.start()
    r.media.resolve(r.stream)
    r.playback.resolve()
    r.model.resolve(r.detector)
    await r.flush()
    assert.equal(r.stages.at(-1), 'first-frame')
    const failure = assert.rejects(started, /没有可识别的视频帧/)
    t.mock.timers.tick(7_000)
    await failure
    assert.equal(r.frames.length, 0)
    assert.equal(r.detectorClosed, 1)
    assert.equal(r.track.readyState, 'ended')
    assert.equal(r.queuedFrames, 0)
  } finally {
    r.dispose()
  }
})

test('track disconnect during model download aborts immediately without posting a late status', async () => {
  const r = rig()
  try {
    const started = r.start()
    r.media.resolve(r.stream)
    r.playback.resolve()
    await r.flush()
    assert.equal(r.stages.at(-1), 'model')
    r.track.onended?.()
    assert.equal(await started, false)
    assert.equal(r.errors.length, 1)
    assert.match(String(r.errors[0]), /摄像头已经断开/)
    assert.equal(r.receivedSignal?.aborted, true)
    r.model.resolve(r.detector)
    await r.flush()
    assert.equal(r.detectorClosed, 1)
    assert.equal(r.video.srcObject, null)
    assert.equal(r.queuedFrames, 0)
  } finally {
    r.dispose()
  }
})

test('processes each distinct presented frame at 30 FPS, not every other frame', async () => {
  const r = rig(true)
  try {
    const started = r.start()
    r.media.resolve(r.stream)
    r.playback.resolve()
    r.model.resolve(r.detector)
    await r.flush()
    assert.deepEqual(r.requestedRate, { ideal: 30, max: 30 })
    assert.equal(r.queuedFrames, 0)
    r.video.readyState = 4
    for (let i = 0; i < 30; i++) {
      assert.equal(r.queuedVideoFrames, 1)
      r.present(100 + (1000 * i) / 30, i / 30)
    }
    assert.equal(await started, true)
    assert.equal(r.frames.length, 30)
    r.present(1100, 29 / 30)
    assert.equal(r.frames.length, 30, 'unchanged video timestamp must not be analyzed twice')
    r.camera.stop()
    assert.equal(r.queuedVideoFrames, 0)
    assert.equal(r.detectorClosed, 1)
  } finally {
    r.dispose()
  }
})

test('video callback stalls clear hand state once and disconnect after seven seconds', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const r = rig(true)
  try {
    const started = r.start()
    r.media.resolve(r.stream)
    r.playback.resolve()
    r.model.resolve(r.detector)
    await r.flush()
    r.video.readyState = 4
    r.present(30, 0)
    assert.equal(await started, true)
    r.setClock(310)
    t.mock.timers.tick(250)
    assert.deepEqual(r.frames, [
      { hands: [], time: 30 },
      { hands: [], time: 310 },
    ])
    r.setClock(580)
    t.mock.timers.tick(250)
    assert.equal(r.frames.length, 2)
    r.setClock(7100)
    t.mock.timers.tick(250)
    assert.equal(r.queuedVideoFrames, 0)
    assert.equal(r.track.readyState, 'ended')
    assert.match(String(r.errors[0]), /没有可识别的视频帧/)
  } finally {
    r.dispose()
  }
})
