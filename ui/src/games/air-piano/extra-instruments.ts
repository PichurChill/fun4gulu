export type ExtraInstrumentId = 'guzheng' | 'erhu' | 'violin' | 'kalimba'
export type InstrumentId = 'piano' | 'guitar' | 'drums' | ExtraInstrumentId

export const isBowedInstrument = (id: InstrumentId): id is 'erhu' | 'violin' =>
  id === 'erhu' || id === 'violin'
