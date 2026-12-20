import assert from 'node:assert/strict'
import test from 'node:test'
import { createJiti } from 'jiti'
import type { CameraStage, BandFrame } from '../src/games/air-piano/camera.ts'
import type { BandDetector } from '../src/games/air-piano/runtime.ts'
import { BandGestures } from '../src/games/air-piano/band-gesture.ts'
import { LiveComposer } from '../src/games/air-piano/music.ts'
import { handFixture } from './air-hand-fixture.ts'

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
  const model = deferred<BandDetector>()
  const playback = deferred<void>()
  const errors: unknown[] = []
  const frames: BandFrame[] = []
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
  const detector: BandDetector = {
    detectForVideo: () => ({ landmarks: [], handedness: [], poses: [] }),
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
    present(now: number, presentedFrames: number, mediaTime: number) {
      clock = now
      for (const [id, cb] of [...videoFrames]) {
        videoFrames.delete(id)
        cb(now, { presentedFrames, mediaTime } as VideoFrameCallbackMetadata)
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
      r.present(100 + (1000 * i) / 30, i + 1, i / 30)
    }
    assert.equal(await started, true)
    assert.equal(r.frames.length, 30)
    r.present(1100, 30, 29 / 30)
    assert.equal(r.frames.length, 30, 'the same presented frame must not be analyzed twice')
    r.camera.stop()
    assert.equal(r.queuedVideoFrames, 0)
    assert.equal(r.detectorClosed, 1)
  } finally {
    r.dispose()
  }
})

test('实时视频时间戳固定时持续识别，手离开超过七秒再挥动仍能演奏吉他', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const r = rig(true)
  try {
    const started = r.start()
    r.media.resolve(r.stream)
    r.playback.resolve()
    r.model.resolve(r.detector)
    await r.flush()
    r.video.readyState = 4
    r.detector.detectForVideo = (_, time) => {
      if (time >= 2000 && time < 10000) return { landmarks: [], handedness: [], poses: [] }
      const x = 0.5 + 0.09 * Math.sin((time * Math.PI) / 400)
      return {
        poses: [],
        landmarks: [[...handFixture('Right', undefined, x).points]],
        handedness: [[{ categoryName: 'Right', score: 0.98 }]],
      }
    }
    for (let i = 1; i <= 300; i++) {
      r.setClock(i * 40)
      t.mock.timers.tick(40)
      r.present(i * 40, i, 0)
      if (i === 1) assert.equal(await started, true)
    }
    assert.deepEqual(r.errors, [])
    assert.equal(r.track.readyState, 'live')
    assert.equal(r.frames.length, 300)
    const gestures = new BandGestures()
    const composer = new LiveComposer()
    const attacks: number[] = []
    for (const { hands, time, bodies } of r.frames) {
      const { moves } = gestures.update(hands, time, ['guitar'], false, bodies)
      for (const move of moves)
        composer.conduct(move.player, time / 1000, move.velocity, move.contour, move.pulse)
      while (composer.next <= time / 1000) {
        const step = composer.advance(['guitar'])
        if (step.notes.some((n) => n.instrument === 'guitar')) attacks.push(step.at)
      }
    }
    assert.ok(attacks.some((at) => at < 2))
    assert.ok(attacks.every((at) => at < 3 || at >= 10))
    assert.ok(attacks.some((at) => at >= 10))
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
    r.present(30, 1, 0)
    assert.equal(await started, true)
    r.setClock(310)
    t.mock.timers.tick(250)
    assert.deepEqual(r.frames, [
      { hands: [], bodies: [], time: 30 },
      { hands: [], bodies: [], time: 310 },
    ])
    r.setClock(580)
    t.mock.timers.tick(250)
    assert.equal(r.frames.length, 2)
    r.setClock(7100)
    t.mock.timers.tick(250)
    assert.equal(r.queuedVideoFrames, 0)
    assert.equal(r.track.readyState, 'ended')
    assert.match(String(r.errors[0]), /画面已停止更新/)
  } finally {
    r.dispose()
  }
})

test('实时流只有肩肘腕时也能下击，腕部被遮挡后清空轨迹，预览继续', async () => {
  const r = rig(true)
  try {
    const started = r.start()
    r.media.resolve(r.stream)
    r.playback.resolve()
    r.model.resolve(r.detector)
    await r.flush()
    r.video.readyState = 4
    r.detector.detectForVideo = (_, time) => {
      const joint = (x: number, y: number, visibility = 1) => ({ x, y, z: 0, visibility })
      const points = Array.from({ length: 33 }, () => joint(0, 0, 0))
      const dy = time <= 120 ? (time - 40) / 1000 : 0
      points[11] = joint(0.8, 0.3)
      points[12] = joint(0.6, 0.3)
      points[14] = joint(0.63, 0.5 + dy)
      points[16] = joint(0.64, 0.56 + dy, time === 160 ? 0 : 1)
      return { landmarks: [], handedness: [], poses: [points] }
    }
    for (let i = 1; i <= 6; i++) r.present(i * 40, i, 0)
    assert.equal(await started, true)
    const gestures = new BandGestures()
    const results = r.frames.map((frame) =>
      gestures.update(frame.hands, frame.time, ['drums'], false, frame.bodies),
    )
    assert.equal(results[0]!.cues[0]!.x, 0.36)
    assert.equal(results[0]!.cues[0]!.fingers, false)
    assert.deepEqual(
      results.map((r) => r.moves.length),
      [0, 0, 1, 0, 0, 0],
    )
    assert.equal(results[3]!.cues.length, 0)
    assert.equal(r.track.readyState, 'live')
    assert.deepEqual(r.errors, [])
  } finally {
    r.dispose()
  }
})
