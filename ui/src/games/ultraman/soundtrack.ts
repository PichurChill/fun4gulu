/** 战斗曲曲目键序列（原创曲 + 初代→盖亚主题曲/战斗配乐），供选单渲染与随机默认曲目 */
export const ULTRA_TRACK_KEYS = [
  'sortie',
  'ultraman',
  'ultraseven',
  'jack',
  'ace',
  'taro',
  'leo',
  'eighty',
  'tiga',
  'tigaInstrumental',
  'dyna',
  'dynaInstrumental',
  'gaia',
  'bgm-ultraman',
  'bgm-ultraman-kaiju',
  'bgm-seven',
  'bgm-seven-appear',
  'bgm-jack',
  'bgm-tiga-dyna',
] as const

/** 随机取一首作为战斗曲，传入 exclude 时避开当前曲目避免连播重复 */
export function randomUltraTrack(exclude?: string, rng: () => number = Math.random): string {
  const pool = exclude ? ULTRA_TRACK_KEYS.filter((key) => key !== exclude) : ULTRA_TRACK_KEYS
  const list = pool.length > 0 ? pool : ULTRA_TRACK_KEYS
  const index = Math.min(list.length - 1, Math.max(0, Math.floor(rng() * list.length)))
  return list[index]!
}

/** 每次打完切换一首不同的战斗曲；若玩家主动静音曲目（off）则保持关闭 */
export function rotateUltraTrack(current: string, rng: () => number = Math.random): string {
  if (current === 'off') return 'off'
  return randomUltraTrack(current, rng)
}
