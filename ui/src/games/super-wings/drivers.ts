import { ref, computed } from 'vue'
import { calibration, type Command, type Driver, type Sample } from './controls'
import { pairTilt, tiltSupported } from './joy'

export function drivers() {
  const kinds = ref<Driver[]>([]),
    hints = ref<string[]>([]),
    connected = ref<boolean[]>([])
  const cameras = computed(() => kinds.value.filter((k) => k === 'camera').length)
  const available = computed(() => connected.value.every(Boolean))
  const lanes: {
    abort: AbortController
    read?: () => Sample | null
    index?: number
    cal: ReturnType<typeof calibration>
  }[] = []
  function close() {
    lanes.forEach((l) => l.abort.abort())
    lanes.length = 0
  }
  function reset(count: number) {
    close()
    kinds.value = []
    hints.value = []
    connected.value = []
    for (let i = 0; i < count; i++) void select(i, 'camera')
  }
  function disabled(i: number, k: Driver) {
    return (
      (k === 'tilt' && !tiltSupported()) ||
      (k === 'stick' && !navigator.getGamepads) ||
      (k !== 'camera' &&
        kinds.value.some((other, j) => i !== j && other !== 'camera' && other !== k))
    )
  }
  async function select(i: number, k: Driver) {
    lanes[i]?.abort.abort()
    const lane = (lanes[i] = { abort: new AbortController(), cal: calibration(k === 'tilt') })
    kinds.value[i] = k
    connected.value[i] = k === 'camera'
    hints.value[i] =
      k === 'camera'
        ? '面向镜头，张开双臂'
        : k === 'stick'
          ? '连接蓝牙手柄后，松开摇杆按 L 或 R'
          : '请选择 Joy-Con'
    if (k !== 'tilt') return
    try {
      const read = await pairTilt(lane.abort.signal)
      if (lane.abort.signal.aborted) return
      lanes[i]!.read = read
      hints.value[i] = '等待运动数据'
    } catch (err) {
      if (!lane.abort.signal.aborted)
        hints.value[i] = err instanceof Error ? err.message : '连接失败'
    }
  }
  function poll(i: number): Command | null {
    const lane = lanes[i]!
    let sample: Sample | null = null
    if (kinds.value[i] === 'stick') {
      const all = navigator.getGamepads()
      if (lane.index === undefined) {
        const pad = all.find(
          (p) =>
            p?.connected &&
            p.buttons.some((b) => b.pressed) &&
            !lanes.some((l) => l.index === p.index),
        )
        if (!pad) return null
        lane.index = pad.index
      }
      const pad = all[lane.index]
      if (pad?.connected)
        sample = { axes: Array.from(pad.axes), buttons: pad.buttons.map((b) => b.pressed) }
    } else {
      if (!lane.read) return null
      sample = lane.read()
    }
    if (!sample) {
      connected.value[i] = false
      hints.value[i] = '未收到数据，点选驾驶方式重新连接'
      return null
    }
    const cmd = lane.cal.sample(sample)
    connected.value[i] = !!cmd
    hints.value[i] = cmd ? '已就绪' : lane.cal.hint
    return cmd
  }
  return { kinds, hints, connected, cameras, available, disabled, reset, select, poll, close }
}
