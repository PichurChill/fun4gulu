// Bluetooth Joy-Con (Switch 1), never the Gamepad button API.
// Protocol: github.com/dekuNukem/Nintendo_Switch_Reverse_Engineering (imu_sensor_notes,
// bluetooth_hid_subcommands); browser transport: github.com/tomayac/joy-con-webhid.
type Side = 0 | 1
type Status = 'calibrating' | 'ready' | 'lost' | 'error'
interface Pad extends EventTarget {
  vendorId: number
  productId: number
  opened: boolean
  open(): Promise<void>
  close(): Promise<void>
  sendReport(id: number, data: Uint8Array): Promise<void>
}
interface HID extends EventTarget {
  requestDevice(o: { filters: { vendorId: number; productId: number }[] }): Promise<Pad[]>
  getDevices(): Promise<Pad[]>
}
const hid = (): HID | undefined =>
  typeof navigator === 'undefined' ? undefined : (navigator as Navigator & { hid?: HID }).hid
export const isRopeJoyConAvailable = () => !!hid()?.requestDevice
const ids = [0x2006, 0x2007] as const
const vendorId = 0x057e
type Vec = [number, number, number]
export function readRopeIMU(data: DataView) {
  if (data.byteLength < 48) return []
  const vec = (p: number, scale: number): Vec =>
    [0, 2, 4].map((d) => data.getInt16(p + d, true) * scale) as Vec
  return [12, 24, 36].map((p) => ({ a: vec(p, 1 / 4096), g: vec(p + 6, 0.06103) }))
}

// Learn the stationary gyro bias, then look for wrist rotation. A translation,
// impact or button press alone is not a turn. Count either a continuous rotation
// or an outward AND return wrist stroke; ignore an isolated flick.
export function createRopeWrist() {
  let n = 0,
    axis = -1,
    dir = 0,
    angle = 0,
    previous = 0,
    idle = 0,
    elapsed = 0
  const bias: Vec = [0, 0, 0]
  function reset() {
    axis = -1
    dir = angle = previous = idle = elapsed = 0
  }
  return {
    get ready() {
      return n >= 60
    },
    reset,
    sample(a: Vec, g: Vec) {
      if (n < 60) {
        if (Math.hypot(...g) > 18 || Math.abs(Math.hypot(...a) - 1) > 0.22) {
          n = 0
          bias.fill(0)
          return false
        }
        n++
        for (let i = 0; i < 3; i++) bias[i] = bias[i]! + (g[i]! - bias[i]!) / n
        return false
      }
      const v = g.map((x, i) => x - bias[i]!)
      if (axis < 0) {
        const max = Math.max(...v.map(Math.abs))
        if (max < 60) return false
        axis = v.findIndex((x) => Math.abs(x) === max)
      }
      const speed = v[axis]!,
        sign = Math.sign(speed)
      elapsed += 5
      if (Math.abs(speed) < 25) {
        if ((idle += 5) > 180) reset()
        return false
      }
      idle = 0
      if (sign !== dir) {
        previous = angle
        angle = 0
        dir = sign
      }
      angle += Math.abs(speed) * 0.005
      if (elapsed >= 140 && ((previous >= 28 && angle >= 28) || angle >= 300)) {
        reset()
        return true
      }
      if (elapsed > 1800) reset()
      return false
    },
  }
}
// Two complete controller cycles within 230ms are a quick double. This is
// measured wrist motion, not measured airtime. A single waits at most one window.
export const ROPE_JOYCON_DOUBLE_MS = 230
export function createRopeTurnBatch(emit: (turns: 1 | 2) => void) {
  let first: number | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  function reset() {
    clearTimeout(timer)
    first = undefined
  }
  return {
    reset,
    turn(now: number) {
      if (first !== undefined) {
        const delta = now - first
        if (delta < 135) return // Cannot be an independent wrist cycle.
        reset()
        if (delta <= ROPE_JOYCON_DOUBLE_MS) {
          emit(2)
          return
        }
        emit(1)
      }
      first = now
      timer = setTimeout(() => {
        reset()
        emit(1)
      }, ROPE_JOYCON_DOUBLE_MS)
    },
  }
}

export async function startRopeJoyCon(opts: {
  players: 1 | 2
  onJump: (player: Side, turns: 1 | 2) => void
  onStatus?: (s: Status) => void
  signal?: AbortSignal
}) {
  const api = hid()
  if (!api) throw Error('此浏览器没有 WebHID；请用桌面 Chrome / Edge，或选择摄像头。')
  opts.signal?.throwIfAborted()
  const chosen = await api.requestDevice({
    filters: ids.map((productId) => ({ vendorId, productId })),
  })
  if (!chosen.length) throw Error('未选择 Joy-Con。')
  const known = [...new Set([...chosen, ...(await api.getDevices())])]
  const pair = ids.map((id) => known.find((d) => d.vendorId === vendorId && d.productId === id))
  if (!pair[0] || !pair[1]) throw Error('请先用蓝牙连接左右 Joy-Con，再点连接选择另一只手柄。')
  const devices = [pair[0], pair[1]]
  const wrists = [createRopeWrist(), createRopeWrist()]
  const batches = ([0, 1] as const).map((player) =>
    createRopeTurnBatch((turns) => opts.onJump(player, turns)),
  )
  const owned = new Set<Pad>(),
    cleanups: (() => void)[] = []
  const last = [-Infinity, -Infinity],
    pending = [-Infinity, -Infinity]
  let stopped = false,
    ready = false,
    timer: ReturnType<typeof setInterval> | undefined
  function stop() {
    if (stopped) return
    stopped = true
    clearInterval(timer)
    for (const b of batches) b.reset()
    for (const f of cleanups) f()
    for (const d of owned) void d.close().catch(() => {})
  }
  function listen(target: EventTarget, type: string, fn: EventListener) {
    target.addEventListener(type, fn)
    cleanups.push(() => target.removeEventListener(type, fn))
  }
  const lost = () => {
    if (!stopped) {
      stop()
      opts.onStatus?.('lost')
    }
  }
  try {
    opts.signal?.throwIfAborted()
    if (opts.signal) listen(opts.signal, 'abort', stop)
    listen(api, 'disconnect', (e) => {
      if (devices.includes((e as Event & { device: Pad }).device)) lost()
    })
    opts.onStatus?.('calibrating')
    for (const [index, d] of devices.entries()) {
      if (stopped) throw Error('连接已取消')
      if (d.opened) throw Error('Joy-Con 正在被使用，请先关闭其他手柄会话。')
      await d.open()
      owned.add(d)
      if (stopped) {
        await d.close()
        throw Error('连接已取消')
      }
      let packet = -1
      listen(d, 'inputreport', (event) => {
        const { reportId, data } = event as Event & { reportId: number; data: DataView }
        if (stopped || reportId !== 0x30 || data.byteLength < 48) return
        const tick = data.getUint8(0)
        if (packet === tick) return
        packet = tick
        const now = performance.now(),
          wrist = wrists[index]!
        if (now - last[index]! > 120) {
          wrist.reset()
          pending[index] = -Infinity
        }
        last[index] = now
        for (const { a, g } of readRopeIMU(data)) {
          const turned = wrist.sample(a, g)
          if (!ready && wrists.every((w) => w.ready)) {
            ready = true
            opts.onStatus?.('ready')
          }
          if (!ready || !turned) continue
          if (opts.players === 2) batches[index]!.turn(now)
          else {
            pending[index] = now
            if (Math.abs(pending[0]! - pending[1]!) <= 220) {
              pending.fill(-Infinity)
              batches[0]!.turn(now)
            }
          }
        }
      })
      for (const [seq, sub, arg] of [
        [0, 0x40, 1],
        [1, 3, 0x30],
      ] as const) {
        if (stopped) throw Error('连接已取消')
        await d.sendReport(1, new Uint8Array([seq, 0, 1, 0x40, 0x40, 0, 1, 0x40, 0x40, sub, arg]))
        // Give firmware time to apply each subcommand before changing report mode.
        await new Promise((r) => setTimeout(r, 45))
      }
    }
    if (stopped) throw Error('连接已取消')
    const start = performance.now()
    timer = setInterval(() => {
      if (last.some((t) => performance.now() - Math.max(t, start) > 2500)) lost()
    }, 350)
    return stop
  } catch (e) {
    stop()
    throw e
  }
}
