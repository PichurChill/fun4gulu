export type { InstrumentId } from './extra-instruments'
export const INSTRUMENTS = [
  {
    id: 'piano',
    name: '钢琴',
  },
  {
    id: 'guitar',
    name: '吉他',
  },
  {
    id: 'drums',
    name: '架子鼓',
  },
  {
    id: 'guzheng',
    name: '古筝',
  },
  {
    id: 'erhu',
    name: '二胡',
  },
  {
    id: 'violin',
    name: '小提琴',
  },
  {
    id: 'kalimba',
    name: '卡林巴',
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
