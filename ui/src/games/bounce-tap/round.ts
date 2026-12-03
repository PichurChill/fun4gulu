export type Mode = 'numbers' | 'letters'
export const limit = (mode: Mode) => mode === 'numbers' ? 100 : 26
export const label = (mode: Mode, value: number) =>
  mode === 'numbers' ? String(value) : String.fromCharCode(96 + value)

// 每组三个连续目标从六个位置中无放回抽取。
export function makeRound(mode: Mode, first: number) {
  const cells = [0, 1, 2, 3, 4, 5]
  return Array.from({ length: Math.min(3, limit(mode) - first + 1) }, (_, index) => {
    const cell = cells.splice(Math.floor(Math.random() * cells.length), 1)[0]!
    return { value: first + index, cell }
  })
}
