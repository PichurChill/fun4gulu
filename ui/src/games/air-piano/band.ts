export type InstrumentId = 'piano' | 'guitar' | 'drums'
export const INSTRUMENTS = [
  {
    id: 'piano',
    name: '钢琴',
    icon: '♬',
    hint: '抬高食指，再向下轻点',
    touch: '点琴键，或按下方字母',
  },
  {
    id: 'guitar',
    name: '吉他',
    icon: '♫',
    hint: '食指上下扫过琴弦',
    touch: '在琴弦上滑动，或点和弦',
  },
  {
    id: 'drums',
    name: '架子鼓',
    icon: '●',
    hint: '抬高食指，向下敲鼓',
    touch: '点鼓垫，敲出自己的节奏',
  },
] as const
export const PLAYER_CODES = [
  ['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG'],
  ['KeyJ', 'KeyK', 'KeyL', 'Semicolon', 'Quote'],
] as const
export const PLAYER_LABELS = [
  ['A', 'S', 'D', 'F', 'G'],
  ['J', 'K', 'L', ';', "'"],
] as const
export const DRUM_NAMES = ['大鼓', '小鼓', '踩镲', '通鼓', '拍手'] as const
export const GUITAR_NAMES = ['暖暖', '轻轻', '亮亮', '叮叮', '闪闪'] as const
