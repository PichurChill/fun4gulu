// A keyboard alias and each finger own independent holds. Releasing one cannot steal another.
export type HeldControl = 'left' | 'right' | 'guard' | 'crouch' | 'beam'

export const holdKeys: Readonly<Partial<Record<string, HeldControl>>> = {
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  KeyS: 'guard', ArrowDown: 'guard', ShiftLeft: 'guard', ShiftRight: 'guard',
  KeyC: 'crouch', Space: 'beam', KeyL: 'beam',
}

export class HeldControls {
  private sources = new Map<number | string, HeldControl>()
  has(action: HeldControl) {
    for (const value of this.sources.values()) if (value === action) return true
    return false
  }
  press(source: number | string, action: HeldControl) {
    const first = !this.has(action)
    this.sources.set(source, action)
    return first
  }
  release(source: number | string) { return this.sources.delete(source) }
  clear() { this.sources.clear() }
  get lean(): -1 | 0 | 1 {
    const left = this.has('left'), right = this.has('right')
    return left === right ? 0 : left ? -1 : 1
  }
}
