import { readRopeIMU } from '../ultraman-rope/joycon'
import { hidSample, type Sample } from './controls'
interface Pad extends EventTarget {
  productId: number
  opened: boolean
  open(): Promise<void>
  close(): Promise<void>
  sendReport(id: number, data: Uint8Array): Promise<void>
}
interface Hid {
  requestDevice(options: { filters: { vendorId: number; productId: number }[] }): Promise<Pad[]>
}
const hid = () => (navigator as Navigator & { hid?: Hid }).hid
export const tiltSupported = () => !!hid()?.requestDevice
export async function pairTilt(signal: AbortSignal) {
  const api = hid()
  if (!api) throw Error('倾斜驾驶需要桌面 Chrome 或 Edge 的 WebHID 支持')
  const [device] = await api.requestDevice({
    filters: [0x2006, 0x2007].map((productId) => ({ vendorId: 0x057e, productId })),
  })
  if (!device) throw Error('未选择手柄')
  signal.throwIfAborted()
  if (device.opened) throw Error('这只手柄已经在使用，请选择另一只')
  await device.open()
  let last = -Infinity,
    command: Sample | null = null
  const gravity = [0, 0, 0]
  function report(e: Event) {
    const { reportId, data } = e as Event & { reportId: number; data: DataView }
    if (reportId !== 0x30 || data.byteLength < 48) return
    const now = performance.now()
    let shake = false
    for (const { a, g } of readRopeIMU(data)) {
      const norm = Math.hypot(...a)
      if (Math.hypot(...g) > 320) shake = true
      if (norm < 0.72 || norm > 1.28) continue
      for (let i = 0; i < 3; i++)
        gravity[i] = now - last > 250 ? a[i]! / norm : gravity[i]! * 0.9 + (a[i]! / norm) * 0.1
    }
    if (Math.hypot(...gravity) < 0.65) return
    command = hidSample(
      data,
      device!.productId === 0x2006,
      gravity.slice(),
      shake || !!command?.shake,
    )
    last = now
  }
  function close() {
    device!.removeEventListener('inputreport', report)
    signal.removeEventListener('abort', close)
    if (device!.opened) void device!.close().catch(console.error)
  }
  try {
    signal.throwIfAborted()
    signal.addEventListener('abort', close, { once: true })
    device.addEventListener('inputreport', report)
    for (const [seq, sub, arg] of [
      [0, 0x40, 1],
      [1, 3, 0x30],
    ] as const) {
      signal.throwIfAborted()
      await device.sendReport(
        1,
        new Uint8Array([seq, 0, 1, 0x40, 0x40, 0, 1, 0x40, 0x40, sub, arg]),
      )
      await new Promise((resolve) => setTimeout(resolve, 45))
    }
    signal.throwIfAborted()
    return () => {
      if (signal.aborted || !device.opened || performance.now() - last > 300) return null
      const packet = command
      if (command?.shake) command = { ...command, shake: false }
      return packet
    }
  } catch (err) {
    close()
    throw err
  }
}
