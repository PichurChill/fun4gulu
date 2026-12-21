export type RenderTier = 'desktop' | 'quality' | 'balanced' | 'performance'
export type QualityPreset = 'auto' | 'performance' | 'high' | 'ultra'
export const QUALITY_PRESETS: readonly QualityPreset[] = ['auto', 'performance', 'high', 'ultra']

const QUALITY_STORAGE_KEY = 'fun4gulu:ultraman-quality'

export function loadQualityPreset(): QualityPreset {
  if (typeof window === 'undefined') return 'auto'
  try {
    const raw = window.localStorage.getItem(QUALITY_STORAGE_KEY)
    if (raw && (QUALITY_PRESETS as readonly string[]).includes(raw)) {
      return raw as QualityPreset
    }
  } catch {
    // 隐私模式或禁用存储时回退默认自动档
  }
  return 'auto'
}

export function saveQualityPreset(preset: QualityPreset): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(QUALITY_STORAGE_KEY, preset)
  } catch {
    // 忽略存储写入受限
  }
}

const MOBILE_TIERS = ['performance', 'balanced', 'quality'] as const
const MOBILE_SETTINGS = {
  quality: { maxDpr: 1.5, pixels: 1_050_000, bloom: 0.4, shadowMs: 26 },
  balanced: { maxDpr: 1.25, pixels: 760_000, bloom: 0.3, shadowMs: 33 },
  performance: { maxDpr: 1, pixels: 500_000, bloom: 0, shadowMs: 50 },
} as const

export function renderSettings(tier: RenderTier, width: number, height: number, devicePixelRatio: number) {
  if (tier === 'desktop') return { dpr: Math.min(2, devicePixelRatio), bloom: 0.5, shadowMs: 0 }
  const settings = MOBILE_SETTINGS[tier]
  const dpr = Math.min(devicePixelRatio, settings.maxDpr, Math.sqrt(settings.pixels / (width * height)))
  return { dpr, bloom: settings.bloom, shadowMs: settings.shadowMs }
}

/** 根据用户选择的画质档位与当前自动档位计算最终渲染参数。 */
export function resolveQualitySettings(
  preset: QualityPreset,
  autoTier: RenderTier,
  width: number,
  height: number,
  devicePixelRatio: number,
) {
  if (preset === 'auto') return renderSettings(autoTier, width, height, devicePixelRatio)
  if (preset === 'performance') return renderSettings('performance', width, height, devicePixelRatio)
  const area = Math.max(1, width * height)
  if (preset === 'high') {
    const dpr = Math.min(devicePixelRatio, 2, Math.sqrt(2_000_000 / area))
    return { dpr, bloom: 0.45, shadowMs: 0 }
  }
  // 超清档：小视口手机跑满原生 3x 像素供投屏大屏锐利显示，桌面大视口维持 2x 上限
  const maxDpr = Math.max(2, Math.min(3, Math.sqrt(3_600_000 / area)))
  return { dpr: Math.min(devicePixelRatio, maxDpr), bloom: 0.5, shadowMs: 0 }
}

/** At ~120 Hz allow a second rAF for input while reusing the displayed frame. */
export function shouldRenderBattleFrame(tier: RenderTier, rafMs: number, sinceDrawMs: number): boolean {
  return tier === 'desktop' || rafMs > 10.2 || sinceDrawMs >= 13.4
}

// 目标是稳定的 60 帧节奏，不强迫 120Hz 屏幕跑满原生像素。
// 短时卡顿不换档；恢复升档比降档更慢，防止战斗中画质变化来回振荡。
export class BattleRenderBudget {
  private index = 1
  private samples = 0
  private slowFrames = 0
  private fastFrames = 0
  private elapsed = 0
  private badWindows = 0
  private goodWindows = 0

  constructor(private readonly mobile: boolean) {}

  get tier(): RenderTier {
    return this.mobile ? MOBILE_TIERS[this.index]! : 'desktop'
  }

  resetSamples(): void {
    this.samples = this.slowFrames = this.fastFrames = 0
    this.elapsed = this.badWindows = this.goodWindows = 0
  }

  observe(interval: number): boolean {
    if (!this.mobile || !Number.isFinite(interval) || interval <= 0) return false
    if (interval > 160) {
      this.resetSamples()
      return false
    }
    this.elapsed += interval
    this.samples++
    if (interval > 21) this.slowFrames++
    if (interval <= 18.5) this.fastFrames++
    if (this.elapsed < 900) return false

    const slow = this.slowFrames / this.samples
    const fast = this.fastFrames / this.samples
    this.badWindows = slow >= 0.30 ? this.badWindows + 1 : 0
    this.goodWindows = fast >= 0.95 ? this.goodWindows + 1 : 0
    this.samples = this.slowFrames = this.fastFrames = this.elapsed = 0
    const next = this.badWindows >= 2 ? Math.max(0, this.index - 1)
      : this.goodWindows >= 5 ? Math.min(MOBILE_TIERS.length - 1, this.index + 1) : this.index
    if (next === this.index) return false
    this.index = next
    this.resetSamples()
    return true
  }
}
