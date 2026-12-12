import type { RopePose } from './motion'
import { RopeJumpRig } from './jumpRig'
import * as T from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { loadGltfCached } from '../ultraman/assetCache'
import { BootContact } from '../ultraman/bootContact'
import { HERO_PROFILES, type HeroFingerRig, type HeroId } from '../ultraman/heroes'
import { releaseModel } from '../ultraman/releaseModel'

export const ROPE_THEMES = [
  'harbor',
  'city',
  'nebula',
  'alpine',
  'dunes',
  'sakura',
  'aurora',
] as const
export type RopeTheme = (typeof ROPE_THEMES)[number]
const TAU = Math.PI * 2
const PLAYER_COLORS = [0x40fff7, 0xffb338] as const
function releaseJumperAssets(root: T.Object3D) {
  const skeletons = new Set<T.Skeleton>()
  root.traverse((node) => {
    if (node instanceof T.SkinnedMesh) skeletons.add(node.skeleton)
  })
  for (const skeleton of skeletons) skeleton.dispose()
  releaseModel(root)
}

// A planted player can turn a rope quietly. Give the avatar just enough boot
// clearance at the underside, while measured takeoff controls actual hop height.
export function stagePose(input: RopePose | null) {
  const angle = input?.angle ?? Math.PI,
    taut = input?.taut ?? 0
  const clearance = 0.13 * Math.max(0, -Math.cos(angle)) * taut
  const lift = Math.max(clearance, Math.min(0.75, (input?.lift ?? 0) * 1.65))
  const bend = input?.bend ?? 0.15
  return { angle, taut, lift, bend }
}

const scenery = {
  harbor: { view: 'seaside', center: 0.64, tint: '#fdbe7740', model: 'port_gantry_crane', side: -1 },
  city: { view: 'city', center: 0.65, tint: '#ff96575c', model: 'tokyo_pylon_hq', side: 1 },
  nebula: { view: 'city', center: 0.29, tint: '#181343c9', model: 'tower_cyber_neon', side: -1 },
  alpine: { view: 'mountain', center: 0.48, tint: '#c9e9ff24', model: 'mountain_radar_base', side: 1 },
  dunes: { view: 'volcano', center: 0.56, tint: '#e16e3440', model: 'volcano_basalt_spire', side: -1 },
  sakura: { view: 'seaside', center: 0.23, tint: '#ffc1b954', model: 'tower_glass_hq', side: 1 },
  aurora: { view: 'mountain', center: 0.68, tint: '#123356b8', model: 'mountain_radar_base', side: -1 },
} as const

function backdrop(theme: RopeTheme, image: HTMLImageElement, width: number, height: number) {
  const canvas = document.createElement('canvas')
  const ratio = Math.min(1.5, 1920 / width, 1200 / height)
  canvas.width = Math.round(width * ratio)
  canvas.height = Math.round(height * ratio)
  const context = canvas.getContext('2d')!
  const { center, tint } = scenery[theme]
  const cropHeight = Math.min(image.height * 0.39, image.width * 0.59 * height / width)
  const cropWidth = cropHeight * width / height
  const left = T.MathUtils.clamp(center * image.width - cropWidth / 2, 0, image.width - cropWidth)
  context.drawImage(image, left, image.height / 2 - cropHeight * 0.59, cropWidth, cropHeight,
    0, 0, canvas.width, canvas.height)
  const light = context.createLinearGradient(0, 0, 0, canvas.height)
  light.addColorStop(0, tint)
  light.addColorStop(0.61, tint)
  light.addColorStop(1, '#132132b5')
  context.fillStyle = light
  context.fillRect(0, 0, canvas.width, canvas.height)
  if (theme === 'aurora' || theme === 'nebula') {
    context.scale(canvas.width, canvas.height)
    for (let index = 1; index <= 115; index++) {
      const size = (index % 4 + 1) * 0.00055
      context.fillStyle = index % 3 ? '#d9eaff9e' : '#fff6ca'
      context.fillRect((index * 0.618034) % 1, Math.sin(index * 31.3) ** 2 * 0.4, size * height / width, size)
    }
    if (theme === 'aurora') {
      const glow = context.createLinearGradient(0, 0.06, 0, 0.42)
      glow.addColorStop(0, '#6e89ee00')
      glow.addColorStop(0.7, '#67efbf80')
      glow.addColorStop(1, '#67efbf00')
      context.fillStyle = glow
      context.beginPath()
      context.moveTo(0, 0.4)
      context.bezierCurveTo(0.3, 0.45, 0.63, 0.03, 1, 0.28)
      context.lineTo(1, 0)
      context.lineTo(0, 0)
      context.fill()
    }
  }
  const texture = new T.CanvasTexture(canvas)
  texture.colorSpace = T.SRGBColorSpace
  texture.generateMipmaps = false
  texture.minFilter = T.LinearFilter
  return texture
}

const wq = new T.Quaternion(),
  adj = new T.Quaternion(),
  target = new T.Vector3()
const world = new T.Vector3(),
  wristA = new T.Vector3(),
  wristB = new T.Vector3()
interface Link {
  bone: T.Object3D
  rest: T.Quaternion
  axis: T.Vector3
}
function link(bone: T.Object3D, tip: T.Object3D): Link {
  const dir = tip.getWorldPosition(new T.Vector3()).sub(bone.getWorldPosition(new T.Vector3()))
  dir.applyQuaternion(bone.parent!.getWorldQuaternion(new T.Quaternion()).invert()).normalize()
  return { bone, rest: bone.quaternion.clone(), axis: dir }
}
function aim(l: Link, x: number, y: number, z: number) {
  target.set(x, y, z).normalize().applyQuaternion(l.bone.parent!.getWorldQuaternion(wq).invert())
  l.bone.quaternion.copy(adj.setFromUnitVectors(l.axis, target)).multiply(l.rest)
}

function gripHandle(hand: T.Object3D, fingers: HeroFingerRig) {
  const knuckle = (name: string) => hand.getObjectByName(name)!.getWorldPosition(new T.Vector3())
  const middle = knuckle(fingers.mid[0]!)
  const forward = middle.clone().sub(hand.getWorldPosition(new T.Vector3())).normalize()
  const palm = forward.clone().cross(knuckle(fingers.index[0]!).sub(knuckle(fingers.pinky[0]!))).normalize()
  if (palm.y > 0) palm.negate()
  for (const [finger, chain] of Object.entries(fingers) as [keyof HeroFingerRig, readonly string[]][]) {
    const inward = finger === 'thumb' ? middle.clone().sub(knuckle(chain[0]!)).normalize() : palm
    const positions = chain.map(knuckle)
    for (let i = chain.length - 1; i >= 0; i--) {
      const joint = hand.getObjectByName(chain[i]!)!
      const j = Math.min(i, chain.length - 2)
      const axis = positions[j + 1]!.clone().sub(positions[j]!).cross(inward).normalize()
      axis.applyQuaternion(joint.getWorldQuaternion(wq).invert())
      joint.rotateOnAxis(axis, finger === 'thumb' ? 0.5 : i === 1 ? 1.2 : 0.95)
    }
  }
}

const CABLE_STEPS = 36,
  CABLE_SIDES = 5
function cableGeometry() {
  const g = new T.BufferGeometry()
  const a = new T.BufferAttribute(new Float32Array((CABLE_STEPS + 1) * CABLE_SIDES * 3), 3)
  a.setUsage(T.DynamicDrawUsage)
  g.setAttribute('position', a)
  const indices: number[] = []
  for (let i = 0; i < CABLE_STEPS; i++)
    for (let j = 0; j < CABLE_SIDES; j++) {
      const a = i * CABLE_SIDES + j,
        b = i * CABLE_SIDES + ((j + 1) % CABLE_SIDES)
      indices.push(a, b, a + CABLE_SIDES, b, b + CABLE_SIDES, a + CABLE_SIDES)
    }
  g.setIndex(indices)
  return g
}
export class Jumper {
  readonly group = new T.Group()
  readonly body = new T.Group()
  readonly cable = new T.Mesh(
    cableGeometry(),
    new T.MeshBasicMaterial({ color: 0xffffff, side: T.DoubleSide, toneMapped: false }),
  )
  readonly anchors: T.Object3D[] = []
  private readonly arms: { upper: Link; fore: Link; wrist: Link; sign: number }[] = []
  private readonly jumpRig: RopeJumpRig
  private readonly contact: BootContact
  readonly shadow: T.Mesh<T.CircleGeometry, T.MeshBasicMaterial>
  private from: RopePose | null = null
  private to: RopePose | null = null
  private received = 0
  private interval = 0
  private readonly samples = Array.from({ length: CABLE_STEPS + 1 }, () => new T.Vector3())
  private tangent = new T.Vector3()
  private normal = new T.Vector3()
  private binormal = new T.Vector3()
  constructor(
    readonly id: HeroId,
    model: T.Group,
    slot: number,
  ) {
    this.group.add(this.body)
    this.body.add(model)
    const profile = HERO_PROFILES[id]
    model.updateMatrixWorld(true)
    const bounds = new T.Box3().setFromObject(model)
    const scale = 1.95 / (bounds.max.y - bounds.min.y),
      center = bounds.getCenter(new T.Vector3())
    model.scale.multiplyScalar(scale)
    model.position.set(-center.x * scale, -bounds.min.y * scale, -center.z * scale)
    model.rotation.y += profile.facingYaw
    this.group.updateMatrixWorld(true)
    this.jumpRig = new RopeJumpRig(model)
    const b = profile.bones
    function bone(name: string) {
      const obj = model.getObjectByName(name)
      if (!obj) throw new Error('缺少跳绳角色骨骼：' + name)
      return obj
    }
    for (const side of ['L', 'R'] as const) {
      const up = bone(b[('upperArm' + side) as 'upperArmL' | 'upperArmR']),
        lo = bone(b[('lowerArm' + side) as 'lowerArmL' | 'lowerArmR'])
      const hand = bone(b[('hand' + side) as 'handL' | 'handR']),
        mid = bone(b[('fingers' + side) as 'fingersL' | 'fingersR'].mid[0]!)
      const sign = up.getWorldPosition(world).x >= 0 ? 1 : -1
      this.arms.push({ upper: link(up, lo), fore: link(lo, hand), wrist: link(hand, mid), sign })
      const anchor = new T.Object3D()
      hand.add(anchor)
      anchor.position.copy(mid.position).multiplyScalar(0.86)
      gripHandle(hand, side === 'L' ? b.fingersL : b.fingersR)
      this.anchors.push(anchor)
    }
    this.contact = new BootContact(model, bone(b.footL), bone(b.footR))
    model.traverse((o) => {
      if (!(o instanceof T.Mesh)) return
      if (o instanceof T.SkinnedMesh) o.frustumCulled = false
      for (const mat of Array.isArray(o.material) ? o.material : [o.material]) {
        if (mat instanceof T.MeshStandardMaterial) {
          if (!mat.metalnessMap) mat.metalness = Math.min(mat.metalness, 0.2)
          if (!mat.roughnessMap) mat.roughness = Math.max(0.36, Math.min(0.66, mat.roughness))
        }
      }
    })
    this.cable.material.color.setHex(PLAYER_COLORS[slot as 0 | 1])
    this.cable.frustumCulled = false
    this.group.add(this.cable)
    const pixels = new Uint8Array(64 * 64 * 4).fill(255)
    for (let index = 0; index < 64 * 64; index++) {
      const radius = Math.hypot(index % 64 - 31.5, Math.floor(index / 64) - 31.5)
      pixels[index * 4 + 3] = 255 * (1 - T.MathUtils.smoothstep(radius, 0, 32))
    }
    const shadowMap = new T.DataTexture(pixels, 64, 64)
    shadowMap.magFilter = T.LinearFilter
    shadowMap.needsUpdate = true
    this.shadow = new T.Mesh(
      new T.CircleGeometry(1, 40),
      new T.MeshBasicMaterial({
        color: 0x132636,
        map: shadowMap,
        transparent: true,
        opacity: 0.25,
        depthWrite: false,
      }),
    )
    this.shadow.rotation.x = -Math.PI / 2
    this.shadow.scale.set(0.34, 0.16, 1)
    this.shadow.position.y = 0.008
    this.group.add(this.shadow)
    this.update(0)
  }
  setMotion(pose: RopePose | null, now: number) {
    this.from = pose ? this.sample(now) : null
    this.interval = this.from ? now - this.received : 0
    this.received = now
    this.to = pose
  }
  private sample(now: number): RopePose | null {
    const a = this.from
    const b = this.to
    if (!a || !b || this.interval <= 0 || now >= this.received + this.interval) return b
    const t = Math.max(0, (now - this.received) / this.interval)
    const delta = b.angle - a.angle
    const angle = a.taut && b.taut
      ? a.angle + Math.atan2(Math.sin(delta), Math.cos(delta)) * t
      : a.taut ? a.angle : b.angle
    return {
      lift: T.MathUtils.lerp(a.lift, b.lift, t),
      bend: T.MathUtils.lerp(a.bend, b.bend, t),
      taut: T.MathUtils.lerp(a.taut, b.taut, t),
      angle,
    }
  }
  update(t: number) {
    const { lift, bend, angle, taut } = stagePose(this.sample(t))
    const sw = Math.sin(angle),
      cw = Math.cos(angle),
      breath = Math.sin(t * 2.3) * 0.016
    this.body.position.y = 0
    this.jumpRig.apply(bend, lift)
    for (const a of this.arms) {
      aim(a.upper, a.sign * 0.22, -0.96, -0.16 + breath + 0.09 * sw * taut + 0.09 * bend)
      aim(
        a.fore,
        a.sign * (0.5 + 0.08 * cw * taut),
        -0.25 + cw * 0.35 * taut,
        0.75 + sw * 0.22 * taut,
      )
      aim(a.wrist, a.sign * 0.62, -0.28 + 0.2 * cw * taut, 0.4 + 0.18 * sw * taut)
    }
    // 测量靴底前同步蒙皮绑定逆矩阵，与渲染器使用相同的世界变换。
    this.group.updateMatrixWorld(true)
    this.body.position.y = lift - this.contact.bottomY()
    this.body.updateMatrixWorld(true)
    this.anchors[0]!.getWorldPosition(wristA)
    this.anchors[1]!.getWorldPosition(wristB)
    this.group.worldToLocal(wristA)
    this.group.worldToLocal(wristB)
    for (let i = 0; i <= CABLE_STEPS; i++) {
      const a = (Math.PI * i) / CABLE_STEPS,
        arc = Math.sin(a)
      const point = this.samples[i]!.lerpVectors(wristA, wristB, (1 - Math.cos(a)) * 0.5)
      const handY = point.y
      const dy = cw >= 0 ? 1.42 * cw : (handY - 0.025) * cw
      point.y += arc * T.MathUtils.lerp(-handY + 0.032, dy, taut)
      point.z += arc * T.MathUtils.lerp(0.38, sw * 1.12, taut)
    }
    const positions = this.cable.geometry.getAttribute('position') as T.BufferAttribute
    for (let i = 0; i <= CABLE_STEPS; i++) {
      const p = this.samples[i]!
      this.tangent
        .subVectors(this.samples[Math.min(i + 1, CABLE_STEPS)]!, this.samples[Math.max(0, i - 1)]!)
        .normalize()
      this.normal
        .set(0, Math.abs(this.tangent.y) > 0.9 ? 0 : 1, Math.abs(this.tangent.y) > 0.9 ? 1 : 0)
        .cross(this.tangent)
        .normalize()
      this.binormal.crossVectors(this.tangent, this.normal)
      for (let j = 0; j < CABLE_SIDES; j++) {
        const a = (j * TAU) / CABLE_SIDES,
          grip = i < 2 || i > CABLE_STEPS - 2,
          thick = grip ? 0.023 : 0.014
        world
          .copy(p)
          .addScaledVector(this.normal, Math.cos(a) * thick)
          .addScaledVector(this.binormal, Math.sin(a) * thick)
        positions.setXYZ(i * CABLE_SIDES + j, world.x, world.y, world.z)
      }
    }
    positions.needsUpdate = true
    this.shadow.material.opacity = 0.6 - lift * 0.58
    this.shadow.scale.set(0.5 + lift * 0.25, 0.32 + lift * 0.12, 1)
    return t < this.received + this.interval
  }
  dispose() {
    this.group.removeFromParent()
    releaseJumperAssets(this.group)
  }
}

const palette = (
  plate: number,
  edge: number,
  lines: number,
  marks: number,
  sky: number,
  earth: number,
  sun: number,
) => ({ plate, edge, lines, marks, sky, earth, sun })
const paint = {
  alpine: palette(0xc4d8e2, 0x7c9bb1, 0x889faf, 0xffab75, 0xe2f6ff, 0xa0b5c7, 0xf8f3e3),
  dunes: palette(0xcc9e78, 0x997965, 0x9e765f, 0xffe7a4, 0xffe6d4, 0xa48983, 0xffdeb2),
  sakura: palette(0xd5b7b4, 0xad8289, 0xb68f9a, 0xfde5ab, 0xfff0f7, 0xaba29c, 0xfff0d9),
  aurora: palette(0x7696a9, 0x35566c, 0x8fbcbf, 0xc1f7ca, 0xdcf9fa, 0x708aa6, 0xe3fcfa),

  harbor: {
    plate: 0xcbdedc,
    edge: 0x64898f,
    lines: 0x779fa5,
    marks: 0xefcc79,
    sky: 0xeeffff,
    earth: 0x8e9291,
    sun: 0xffeed0,
  },
  city: {
    plate: 0xdecec1,
    edge: 0x8a7880,
    lines: 0xb29a94,
    marks: 0xffd394,
    sky: 0xffece5,
    earth: 0x998393,
    sun: 0xffe2b4,
  },
  nebula: {
    plate: 0x56647e,
    edge: 0x2b3553,
    lines: 0x88a4ba,
    marks: 0x9ce8ef,
    sky: 0xd9e4ff,
    earth: 0x847a99,
    sun: 0xf0e9ff,
  },
}
function court() {
  const root = new T.Group()
  const plate = new T.MeshStandardMaterial({ roughness: 0.88, metalness: 0.05 })
  const edge = new T.MeshStandardMaterial({ roughness: 0.75, metalness: 0.14 })
  const stripe = new T.MeshBasicMaterial({ side: T.DoubleSide })
  const mark = new T.MeshBasicMaterial({ side: T.DoubleSide })
  const disk = new T.Mesh(new T.CylinderGeometry(4.2, 4.12, 0.18, 72), [edge, plate, edge])
  disk.scale.z = 0.75
  disk.position.y = -0.09
  root.add(disk)
  function ring(radius: number, width: number, mat: T.Material, z = 0.75) {
    const mesh = new T.Mesh(new T.RingGeometry(radius - width, radius, 72), mat)
    mesh.rotation.x = -Math.PI / 2
    mesh.scale.y = z
    mesh.position.y = 0.003
    root.add(mesh)
  }
  ring(4.12, 0.025, mark)
  ring(3.85, 0.018, stripe)
  ring(3.73, 0.012, stripe)
  ring(2.35, 0.013, stripe)
  ring(2.31, 0.008, mark)
  // Printed lane ticks on the training deck, drawn in a single batch.
  const ticks = new T.InstancedMesh(new T.PlaneGeometry(1, 1), stripe, 60)
  const o = new T.Object3D()
  for (let i = 0; i < 60; i++) {
    const a = (i * TAU) / 60,
      r = 3.65
    o.position.set(Math.cos(a) * r, 0.0035, 0.75 * Math.sin(a) * r)
    o.rotation.set(-Math.PI / 2, 0, -a)
    o.scale.set(i % 5 === 0 ? 0.13 : 0.055, 0.025, 1)
    o.updateMatrix()
    ticks.setMatrixAt(i, o.matrix)
  }
  root.add(ticks)
  return { root, plate, edge, stripe, mark }
}

export class RopeStage {
  private renderer: T.WebGLRenderer
  private scene = new T.Scene()
  private camera = new T.OrthographicCamera()
  private loader = new GLTFLoader()
  private readonly floor = court()
  private sky = new T.HemisphereLight(0xffffff, 0xaab5bf, 1.95)
  private sun = new T.DirectionalLight(0xfff1d6, 2.25)
  private theme: RopeTheme = 'harbor'
  private background?: T.CanvasTexture
  private panorama?: HTMLImageElement
  private landmark?: T.Group
  private setting?: RopeTheme
  private settingGeneration = 0
  private settingLoad: Promise<void> = Promise.resolve()
  private actors: Jumper[] = []
  private generation = 0
  private requested = ''
  private loading: Promise<void> = Promise.resolve()
  private disposed = false
  private paused = false
  private last = 0
  private frame = 0
  private observer: ResizeObserver
  private matte = window.matchMedia('(prefers-reduced-motion: reduce)')
  constructor(private host: HTMLElement) {
    this.renderer = new T.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'low-power',
      stencil: false,
    })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.65))
    this.renderer.toneMapping = T.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.08
    const canvas = this.renderer.domElement
    canvas.style.cssText = 'display:block;width:100%;height:100%;pointer-events:none'
    canvas.setAttribute('aria-hidden', 'true')
    this.host.appendChild(canvas)
    this.camera.near = 0.1
    this.camera.far = 40
    this.sun.position.set(-3.5, 6, 3.8)
    const rim = new T.DirectionalLight(0xb7e8ff, 1.8)
    rim.position.set(2.8, 3, -4)
    this.scene.add(this.sky, this.sun, rim, this.floor.root)
    this.applyTheme()
    this.observer = new ResizeObserver(() => this.resize())
    this.observer.observe(host)
    this.resize()
    this.frame = requestAnimationFrame(this.loop)
  }
  private applyTheme() {
    const t = paint[this.theme]
    this.floor.plate.color.setHex(t.plate)
    this.floor.edge.color.setHex(t.edge)
    this.floor.stripe.color.setHex(t.lines)
    this.floor.mark.color.setHex(t.marks)
    this.sky.color.setHex(t.sky)
    this.sky.groundColor.setHex(t.earth)
    this.sun.color.setHex(t.sun)
  }
  private resize() {
    if (this.disposed) return
    const w = this.host.clientWidth,
      h = this.host.clientHeight
    if (!w || !h) return
    const aspect = w / h
    // 单人略侧身看清膝踝伸屈；双人保持接近正面，两个站区都清楚。
    const yaw = T.MathUtils.degToRad(this.actors.length > 1 ? 7 : 16)
    const duo = this.actors.length > 1
    const focus = duo ? 1.15 : 1.44
    this.camera.position.set(7 * Math.sin(yaw), focus + 1.36, 7 * Math.cos(yaw))
    this.camera.lookAt(0, focus, 0)
    const height = duo ? Math.max(3.4, 4.35 / aspect) : Math.max(3.8, 2.05 / aspect)
    this.camera.left = (-height * aspect) / 2
    this.camera.right = -this.camera.left
    this.camera.top = height / 2
    this.camera.bottom = -this.camera.top
    this.camera.updateProjectionMatrix()
    this.renderer.setSize(w, h, false)
    if (this.landmark) {
      const offset = height * aspect * 0.38 * scenery[this.theme].side
      this.landmark.position.set(offset, -0.42, -3.8).applyAxisAngle(T.Object3D.DEFAULT_UP, yaw)
      this.landmark.rotation.y = yaw - 0.45
    }
    if (this.panorama) {
      const next = backdrop(this.theme, this.panorama, w, h)
      this.scene.background = next
      this.background?.dispose()
      this.background = next
    }
    this.renderer.render(this.scene, this.camera)
  }
  private async loadSetting(theme: RopeTheme, generation: number) {
    const { view, model } = scenery[theme]
    const image = new Image()
    image.src = `/models/ultraman/landscape/${view}.webp`
    const deck = new Image()
    deck.src = `/models/ultraman/landscape/${view === 'volcano' ? 'basalt' : 'pavement'}.webp`
    const [panorama, asset] = await Promise.allSettled([
      Promise.all([image.decode(), deck.decode()]),
      loadGltfCached(this.loader, `/models/ultraman/city_hq/${model}.glb`),
    ])
    const stale = this.disposed || generation !== this.settingGeneration
    if (stale || panorama.status === 'rejected' || asset.status === 'rejected') {
      if (asset.status === 'fulfilled') releaseModel(asset.value.scene)
      if (stale) return
      this.setting = undefined
      if (panorama.status === 'rejected') throw panorama.reason
      if (asset.status === 'rejected') throw asset.reason
      return
    }
    const prop = asset.value.scene
    const bounds = new T.Box3().setFromObject(prop)
    const size = bounds.getSize(new T.Vector3())
    const scale = Math.min(1.45 / size.y, 1.25 / Math.max(size.x, size.z))
    const center = bounds.getCenter(new T.Vector3())
    const group = new T.Group()
    prop.position.set(-center.x, -bounds.min.y, -center.z)
    group.scale.setScalar(scale)
    group.add(prop)
    if (this.landmark) {
      this.landmark.removeFromParent()
      releaseModel(this.landmark)
    }
    this.scene.add(group)
    this.landmark = group
    const surface = new T.Texture(deck)
    surface.wrapS = surface.wrapT = T.RepeatWrapping
    surface.repeat.set(3, 3)
    surface.anisotropy = Math.min(4, this.renderer.capabilities.getMaxAnisotropy())
    surface.needsUpdate = true
    this.floor.plate.map?.dispose()
    this.floor.plate.map = surface
    this.floor.plate.needsUpdate = true
    this.panorama = image
    this.theme = theme
    this.applyTheme()
    this.resize()
  }
  async configure(heroes: HeroId[], theme: RopeTheme): Promise<void> {
    if (this.disposed) return
    if (heroes.length !== 1 && heroes.length !== 2)
      throw new RangeError('跳绳场地只能容纳一或两位英雄')
    if (this.setting !== theme) {
      this.setting = theme
      this.settingLoad = this.loadSetting(theme, ++this.settingGeneration)
    }
    const key = heroes.join(':')
    if (key !== this.requested) {
      this.requested = key
      this.loading = this.loadRoster([...heroes], ++this.generation)
    }
    await Promise.all([this.loading, this.settingLoad])
  }
  private async loadRoster(ids: HeroId[], generation: number) {
    // Reuse unchanged slots. Keep the old roster visible until all replacements are ready.
    const captures = ids.map((id, i) => (this.actors[i]?.id === id ? this.actors[i] : undefined))
    const results = await Promise.allSettled(
      ids.map(async (id, i) => {
        if (captures[i]) return captures[i]!
        const { scene } = await loadGltfCached(this.loader, HERO_PROFILES[id].modelUrl)
        if (generation !== this.generation || this.disposed) {
          releaseJumperAssets(scene)
          return null
        }
        try {
          return new Jumper(id, scene, i)
        } catch (e) {
          releaseJumperAssets(scene)
          throw e
        }
      }),
    )
    const fresh = results.flatMap((r) => (r.status === 'fulfilled' && r.value ? [r.value] : []))
    const failed = results.find((r) => r.status === 'rejected')
    if (generation !== this.generation || this.disposed || failed) {
      for (const a of fresh) if (!captures.includes(a)) a.dispose()
      if (failed && generation === this.generation && !this.disposed) {
        this.requested = ''
        throw failed.reason
      }
      return
    }
    for (const a of this.actors) if (!fresh.includes(a)) a.dispose()
    this.actors = fresh
    this.actors.forEach((a, i) => {
      a.group.position.x = fresh.length === 1 ? 0 : i === 0 ? -1.03 : 1.03
      this.scene.add(a.group)
      a.update(performance.now() / 1000)
    })
    this.resize()
  }
  setMotion(slot: 0 | 1, pose: RopePose | null) {
    const actor = this.actors[slot]
    if (!actor || this.disposed || this.paused) return
    actor.setMotion(pose, performance.now() / 1000)
    this.dirty = true
  }
  private dirty = true
  setPaused(paused: boolean) {
    this.paused = paused
    this.last = 0
    const now = performance.now() / 1000
    for (const actor of this.actors) {
      actor.setMotion(null, now)
      actor.update(now)
    }
    this.renderer.render(this.scene, this.camera)
  }
  private loop = (now: number) => {
    if (this.disposed) return
    this.frame = requestAnimationFrame(this.loop)
    if (document.hidden || this.paused) {
      this.last = 0
      return
    }
    const moving = this.dirty
    if (!moving && this.matte.matches) {
      this.last = 0
      return
    }
    if (!moving && this.last && now - this.last < 40) return
    this.last = now
    this.dirty = false
    for (const actor of this.actors) {
      if (actor.update(now / 1000)) this.dirty = true
    }
    this.renderer.render(this.scene, this.camera)
  }
  dispose() {
    if (this.disposed) return
    this.disposed = true
    ++this.generation
    cancelAnimationFrame(this.frame)
    this.observer.disconnect()
    this.actors.forEach((a) => a.dispose())
    this.actors = []
    releaseModel(this.floor.root)
    if (this.landmark) releaseModel(this.landmark)
    this.panorama = undefined
    this.background?.dispose()
    this.scene.background = null
    this.renderer.dispose()
    this.renderer.forceContextLoss()
    this.renderer.domElement.remove()
  }
}
