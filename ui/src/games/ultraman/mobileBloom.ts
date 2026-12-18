import {
  HalfFloatType, NoBlending, ShaderMaterial, Vector2, WebGLRenderTarget,
  type Texture, type WebGLRenderer,
} from 'three'
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js'

const vertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0., 1.);
  }
`

// 四个双线性采样点覆盖相邻像素，逐级扩大光晕半径。
const filter = /* glsl */ `
  varying vec2 vUv;
  vec3 blur(sampler2D image, vec2 d) {
    return 0.25 * (
      texture2D(image, vUv + d).rgb + texture2D(image, vUv - d).rgb +
      texture2D(image, vUv + vec2(d.x, -d.y)).rgb +
      texture2D(image, vUv + vec2(-d.x, d.y)).rgb
    );
  }
`

function fullscreen(fragmentShader: string, uniforms: Record<string, { value: Texture | Vector2 | null }>) {
  return new ShaderMaterial({
    vertexShader, fragmentShader, uniforms,
    depthTest: false, depthWrite: false, blending: NoBlending,
  })
}

/** 手机端只读一次全尺寸场景做最终合成，避免将辉光写回多采样 HDR 再解析。 */
export class MobileBloomOutput extends Pass {
  private readonly levels = Array.from({ length: 4 }, () =>
    new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false }))
  private readonly offset = new Vector2()
  private readonly source = { value: null as Texture | null }
  private readonly bright = fullscreen(/* glsl */ `
    uniform sampler2D image;
    uniform vec2 offset;
    varying vec2 vUv;
    vec3 highlight(vec2 uv) {
      vec3 c = texture2D(image, uv).rgb;
      return c * smoothstep(1.04, 1.05, luminance(c));
    }
    void main() {
      vec2 d = vec2(offset.x, -offset.y);
      gl_FragColor = vec4(0.25 * (highlight(vUv + offset) + highlight(vUv - offset) +
        highlight(vUv + d) + highlight(vUv - d)), 1.);
    }
  `, { image: this.source, offset: { value: this.offset } })
  private readonly down = fullscreen(/* glsl */ `
    ${filter}
    uniform sampler2D image;
    uniform vec2 offset;
    void main() { gl_FragColor = vec4(blur(image, offset), 1.); }
  `, { image: this.source, offset: { value: this.offset } })
  private readonly combine = fullscreen(/* glsl */ `
    ${filter}
    uniform sampler2D nearGlow, midGlow, farGlow;
    uniform vec2 offset;
    void main() {
      vec3 glow = 0.50 * blur(nearGlow, offset) + 0.32 * blur(midGlow, offset * 2.) +
        0.18 * blur(farGlow, offset * 4.);
      gl_FragColor = vec4(glow, 1.);
    }
  `, {
    nearGlow: { value: this.levels[1]!.texture }, midGlow: { value: this.levels[2]!.texture },
    farGlow: { value: this.levels[3]!.texture }, offset: { value: this.offset },
  })
  private readonly output = fullscreen(/* glsl */ `
    varying vec2 vUv;
    uniform sampler2D image, glow;
    void main() {
      vec3 scene = texture2D(image, vUv).rgb;
      gl_FragColor = vec4(scene + 0.57 * texture2D(glow, vUv).rgb, 1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `, { image: this.source, glow: { value: this.levels[0]!.texture } })
  private readonly quad = new FullScreenQuad()

  constructor() {
    super()
    this.needsSwap = false
  }

  override setSize(width: number, height: number) {
    for (const target of this.levels) {
      target.setSize(width, height)
      width = Math.max(1, Math.round(width / 2))
      height = Math.max(1, Math.round(height / 2))
    }
  }

  override render(renderer: WebGLRenderer, _write: WebGLRenderTarget, read: WebGLRenderTarget) {
    let input = read
    for (const target of this.levels) {
      this.source.value = input.texture
      const radius = input === read ? 0.25 : 0.5
      this.offset.set(radius / target.width, radius / target.height)
      this.draw(renderer, target, input === read ? this.bright : this.down)
      input = target
    }
    const glow = this.levels[0]!
    this.offset.set(1 / glow.width, 1 / glow.height)
    this.draw(renderer, glow, this.combine)
    this.source.value = read.texture
    this.draw(renderer, null, this.output)
  }

  private draw(renderer: WebGLRenderer, target: WebGLRenderTarget | null, material: ShaderMaterial) {
    renderer.setRenderTarget(target)
    this.quad.material = material
    this.quad.render(renderer)
  }

  override dispose() {
    for (const target of this.levels) target.dispose()
    for (const material of [this.bright, this.down, this.combine, this.output]) material.dispose()
    this.quad.dispose()
  }
}
