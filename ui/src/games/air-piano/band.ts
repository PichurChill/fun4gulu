export type { InstrumentId } from './extra-instruments'
export const INSTRUMENTS = [
  {
    id: 'piano',
    name: '钢琴',
    icon: '♬',
    hint: '手掌放平，十根手指都能轻弹',
    touch: '点琴键，或按下方字母',
  },
  {
    id: 'guitar',
    name: '吉他',
    icon: '♫',
    hint: '像拿着拨片一样，用手腕往返扫弦',
    touch: '在琴弦上滑动，或点和弦',
  },
  {
    id: 'drums',
    name: '架子鼓',
    icon: '●',
    hint: '像握着鼓槌一样，下敲后弹起',
    touch: '点鼓垫，敲出自己的节奏',
  },
  {
    id: 'guzheng',
    name: '古筝',
    icon: '≋',
    hint: '轻轻拨动指尖，像拨一根古筝弦',
    touch: '点一根弦，听听木头里的回声',
  },
  {
    id: 'erhu',
    name: '二胡',
    icon: '♩',
    hint: '把手当琴弓，左右慢慢拉',
    touch: '点琴弦，听二胡悠悠拉响',
  },
  {
    id: 'violin',
    name: '小提琴',
    icon: '𝄞',
    hint: '用手腕左右拉弓，慢慢拉更轻柔',
    touch: '一点就拉出一道长长的音',
  },
  {
    id: 'kalimba',
    name: '卡林巴',
    icon: '✧',
    hint: '只用拇指轻拨，其他手指轻松放着',
    touch: '点一片琴舌，听亮亮的声音',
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
export const DRUM_NAMES = ['大鼓', '小鼓', '踩镲', '通鼓', '拍手', '吊镲'] as const
export const GUITAR_NAMES = ['暖暖', '轻轻', '亮亮', '叮叮', '闪闪'] as const

export const STRING_NAMES = {
  guzheng: ['宫', '商', '角', '徵', '羽'],
  erhu: ['低弦', '轻弦', '中弦', '亮弦', '高弦'],
  violin: ['低音', '柔音', '长音', '亮音', '高音'],
  kalimba: ['小雨', '露珠', '星星', '萤火', '月光'],
} as const

export const DRUM_PAD_ORDER = [2, 5, 1, 3, 4, 0] as const
export const DRUM_CODES = ['KeyH', 'BracketLeft'] as const
export const DRUM_LABELS = ['H', '['] as const
