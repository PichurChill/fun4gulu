import { createPianoHandTracker } from './runtime'
import { fingerPosition } from './gesture'

export interface HandCursor {
  id: string
  x: number
  y: number
}
export interface HandFrame {
  cursors: HandCursor[]
  time: number
}

/** The existing same-origin MediaPipe runtime runs inference on the device. No upload/recording. */
export class PianoCamera {
  private stream?: MediaStream
  private detector?: Awaited<ReturnType<typeof createPianoHandTracker>>
  private frame = 0
  private generation = 0
  private video?: HTMLVideoElement

  async start(
    video: HTMLVideoElement,
    onFrame: (frame: HandFrame) => void,
    onError: (error: unknown) => void,
  ) {
    this.stop()
    const generation = this.generation
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('摄像头需要 HTTPS 或本机 localhost。也可以直接点琴键演奏。')
    }
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: 640, height: 480, frameRate: { ideal: 24, max: 30 } },
        audio: false,
      })
    } catch (error) {
      if (generation !== this.generation) return false
      throw error
    }
    if (generation !== this.generation) {
      stream.getTracks().forEach((track) => track.stop())
      return false
    }
    this.stream = stream
    this.video = video
    video.srcObject = stream
    try {
      await video.play()
      if (generation !== this.generation) return false
      const detector = await createPianoHandTracker()
      if (generation !== this.generation) {
        detector.close()
        return false
      }
      this.detector = detector
      const track = stream.getVideoTracks()[0]
      if (!track || track.readyState !== 'live') throw new Error('摄像头已经断开，请重新开启。')
      track.onended = () => {
        this.stop()
        onError(new Error('摄像头已经断开，请重新开启。'))
      }
      let lastVideo = -1
      let lastDetect = -Infinity
      let lastFreshFrame = performance.now()
      const detect = (now: number) => {
        if (generation !== this.generation) return
        try {
          if (video.readyState >= 2 && video.currentTime !== lastVideo && now - lastDetect >= 45) {
            lastVideo = video.currentTime
            lastDetect = now
            lastFreshFrame = now
            const result = detector.detectForVideo(video, now)
            const cursors: HandCursor[] = []
            result.landmarks.forEach((points, i) => {
              const tip = points[8]
              if (!tip || (result.handedness[i]?.[0]?.score ?? 0) < 0.6) return
              cursors.push({
                id: result.handedness[i]?.[0]?.categoryName + '-' + i,
                ...fingerPosition(tip),
              })
            })
            onFrame({ cursors, time: now })
          } else if (now - lastFreshFrame > 250) {
            onFrame({ cursors: [], time: now })
          }
          this.frame = requestAnimationFrame(detect)
        } catch (error) {
          this.stop()
          onError(error)
        }
      }
      this.frame = requestAnimationFrame(detect)
      return true
    } catch (error) {
      if (generation !== this.generation) return false
      this.stop()
      throw error
    }
  }

  stop() {
    this.generation++
    cancelAnimationFrame(this.frame)
    this.frame = 0
    this.stream?.getTracks().forEach((track) => {
      track.onended = null
      track.stop()
    })
    this.stream = undefined
    if (this.video) {
      this.video.pause()
      this.video.srcObject = null
    }
    this.video = undefined
    this.detector?.close()
    this.detector = undefined
  }
}
