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
const PLAYER_COLORS = [0x4ee2df, 0xffb972] as const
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

// Static painted set in the tradition of miniature tokusatsu stages. It is drawn at
// the actual viewport aspect so the landmarks never get cut off in phone portrait.
function backdrop(theme: RopeTheme, w: number, h: number) {
  const cv = document.createElement('canvas')
  const ratio = Math.min(1.35, 1600 / w, 1000 / h)
  cv.width = Math.max(2, Math.round(w * ratio))
  cv.height = Math.max(2, Math.round(h * ratio))
  const c = cv.getContext('2d')!
  c.scale(cv.width / w, cv.height / h)
  let seed = 4187
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0
    return (seed >>> 0) / 4294967296
  }
  const sky = c.createLinearGradient(0, 0, 0, h)
  const shades = {
    harbor: ['#5899bc', '#a1d5df', '#d6ede1', '#538d99'],
    city: ['#716389', '#dc9d93', '#ffdcab', '#706471'],
    nebula: ['#080f35', '#253367', '#605981', '#262c49'],
    alpine: ['#5688bc', '#abd4ea', '#f1f7f2', '#c1d7e1'],
    dunes: ['#b8746c', '#e3a37b', '#f5c887', '#dd9d64'],
    sakura: ['#aaa9c7', '#ddd1d1', '#f5e6cd', '#b1c2a5'],
    aurora: ['#0c2543', '#183b59', '#548e9d', '#b7d7d8'],
  }[theme]
  for (const [i, pos] of [0, 0.37, 0.65, 1].entries()) sky.addColorStop(pos, shades[i]!)
  c.fillStyle = sky
  c.fillRect(0, 0, w, h)
  const edge = h * 0.64,
    u = Math.min(h, w * 0.92) / 520
  function line(x: number, y: number, xx: number, yy: number, col: string, sw: number) {
    c.strokeStyle = col
    c.lineWidth = sw
    c.beginPath()
    c.moveTo(x, y)
    c.lineTo(xx, yy)
    c.stroke()
  }
  function ellipse(x: number, y: number, rx: number, ry: number, color: string) {
    c.fillStyle = color
    c.beginPath()
    c.ellipse(x, y, rx, ry, 0, 0, TAU)
    c.fill()
  }
  function ridges(y: number, amp: number, col: string, k: number) {
    c.fillStyle = col
    c.beginPath()
    c.moveTo(0, h)
    for (let i = 0; i <= 100; i++) {
      const t = i / 100
      c.lineTo(
        t * w,
        y +
          amp *
            (0.55 * Math.sin(t * 13 + k) +
              0.3 * Math.sin(t * 29.4 + 2 * k) +
              0.14 * Math.cos(t * 54.2 + k)),
      )
    }
    c.lineTo(w, h)
    c.closePath()
    c.fill()
  }
  function poly(color: string, ...xy: number[]) {
    c.fillStyle = color
    c.beginPath()
    c.moveTo(xy[0]! * w, xy[1]! * h)
    for (let i = 2; i < xy.length; i += 2) c.lineTo(xy[i]! * w, xy[i + 1]! * h)
    c.closePath()
    c.fill()
  }
  if (theme === 'alpine') {
    poly(
      '#7196ba',
      0,
      0.61,
      0.18,
      0.32,
      0.26,
      0.41,
      0.42,
      0.18,
      0.56,
      0.4,
      0.7,
      0.27,
      0.9,
      0.45,
      1,
      0.35,
      1,
      1,
      0,
      1,
    )
    poly(
      '#eff8ff',
      0.26,
      0.41,
      0.42,
      0.18,
      0.56,
      0.4,
      0.5,
      0.36,
      0.47,
      0.39,
      0.41,
      0.32,
      0.37,
      0.37,
      0.33,
      0.36,
    )
    poly('#d5ebf6', 0.18, 0.32, 0.26, 0.41, 0.21, 0.38, 0.17, 0.42, 0.14, 0.39)
    poly(
      '#dcedf9',
      0.63,
      0.34,
      0.7,
      0.27,
      0.81,
      0.37,
      0.75,
      0.34,
      0.72,
      0.36,
      0.7,
      0.32,
      0.67,
      0.36,
    )
    ridges(h * 0.6, h * 0.039, '#6e9fa7', 5)
    ridges(h * 0.68, h * 0.03, '#b6d4de', 3)
    ridges(h * 0.75, h * 0.045, '#cce7ed', 1)
    for (let i = 0; i < 35; i++) {
      const x = rand(),
        y = 0.67 + rand() * 0.18,
        k = 0.018 + rand() * 0.045
      poly('#456d76', x - k * 0.42, y, x, y - k, x + k * 0.42, y)
      poly(
        '#e4f3f3',
        x - k * 0.23,
        y - k * 0.52,
        x,
        y - k,
        x + k * 0.24,
        y - k * 0.52,
        x,
        y - k * 0.59,
      )
    }
  } else if (theme === 'dunes') {
    ellipse(w * 0.78, h * 0.29, 44 * u, 44 * u, '#fff3cb')
    poly(
      '#cb7d69',
      0,
      0.62,
      0.04,
      0.46,
      0.15,
      0.44,
      0.2,
      0.39,
      0.33,
      0.39,
      0.39,
      0.48,
      0.49,
      0.5,
      0.56,
      0.43,
      0.67,
      0.44,
      0.72,
      0.5,
      0.86,
      0.48,
      0.92,
      0.4,
      1,
      0.4,
      1,
      1,
      0,
      1,
    )
    poly(
      '#a96058',
      0,
      0.53,
      0.12,
      0.53,
      0.16,
      0.55,
      0.31,
      0.53,
      0.39,
      0.57,
      0.48,
      0.56,
      0.62,
      0.53,
      0.74,
      0.58,
      0.87,
      0.55,
      1,
      0.51,
      1,
      1,
      0,
      1,
    )
    ridges(h * 0.64, h * 0.05, '#d59775', 7)
    ridges(h * 0.74, h * 0.032, '#e2ad78', 3)
    ridges(h * 0.82, h * 0.04, '#f1bb82', 2)
    for (let i = 0; i < 55; i++) {
      const x = rand() * w,
        y = (0.77 + rand() * 0.23) * h
      ellipse(x, y, (3 + rand() * 18) * u, (0.4 + rand()) * u, '#e1a474')
    }
  } else if (theme === 'sakura') {
    ridges(h * 0.55, h * 0.06, '#b9c7ac', 4)
    ridges(h * 0.63, h * 0.05, '#8fa991', 2)
    poly('#9dafa6', 0, 0.76, 0.2, 0.72, 0.51, 0.77, 0.68, 0.73, 1, 0.73, 1, 1, 0, 1)
    poly(
      '#93594b',
      0.16,
      0.63,
      0.21,
      0.63,
      0.21,
      0.68,
      0.2,
      0.68,
      0.2,
      0.64,
      0.17,
      0.64,
      0.17,
      0.68,
      0.16,
      0.68,
    )
    poly('#725c5b', 0.14, 0.63, 0.18, 0.6, 0.2, 0.6, 0.23, 0.63)
    for (const [x, y, dir] of [
      [0.14, 0.75, 1],
      [0.84, 0.7, -1],
    ] as const) {
      line(x * w, y * h, (x + dir * 0.03) * w, (y - 0.22) * h, '#6a5255', 8 * u)
      line(
        (x + dir * 0.017) * w,
        (y - 0.13) * h,
        (x + dir * 0.17) * w,
        (y - 0.25) * h,
        '#785f5e',
        4 * u,
      )
      for (let i = 0; i < 58; i++) {
        const dx = (rand() - 0.24) * 0.2 * dir,
          dy = (rand() - 0.5) * 0.14,
          r = (5 + rand() * 14) * u
        ellipse(
          (x + dx) * w,
          (y - 0.23 + dy) * h,
          r * 1.35,
          r,
          ['#d9929e', '#f4b9c5', '#f9d5db'][i % 3]!,
        )
      }
    }
    for (let i = 0; i < 41; i++)
      ellipse(rand() * w, (0.39 + rand() * 0.56) * h, 2.6 * u, 1.35 * u, '#f7d4d9')
  } else if (theme === 'aurora') {
    for (let i = 0; i < 90; i++) ellipse(rand() * w, rand() * edge, u, u, '#d2e9f3')
    for (let i = 0; i < 5; i++) {
      const a = c.createLinearGradient(0, h * 0.14, 0, h * 0.5)
      a.addColorStop(0, 'rgba(111,237,205,0)')
      a.addColorStop(0.6, 'rgba(64,214,174,.12)')
      a.addColorStop(1, 'rgba(137,249,180,.52)')
      c.fillStyle = a
      c.beginPath()
      c.moveTo(-w * 0.1, h * (0.16 + 0.04 * i))
      c.bezierCurveTo(
        w * 0.2,
        h * (0.52 + 0.02 * i),
        w * 0.5,
        h * 0.12,
        w * 1.1,
        h * (0.21 + 0.015 * i),
      )
      c.bezierCurveTo(
        w * 0.5,
        h * 0.21,
        w * 0.44,
        h * (0.48 + 0.027 * i),
        -w * 0.1,
        h * (0.19 + 0.044 * i),
      )
      c.fill()
    }
    ridges(h * 0.6, h * 0.065, '#536e8e', 4)
    poly(
      '#86b4c4',
      0,
      0.71,
      0.14,
      0.65,
      0.27,
      0.72,
      0.46,
      0.68,
      0.58,
      0.71,
      0.68,
      0.66,
      0.82,
      0.72,
      1,
      0.63,
      1,
      1,
      0,
      1,
    )
    poly('#698f9f', 0, 0.87, 0.13, 0.73, 0.22, 0.77, 0.38, 0.73, 0.22, 0.81, 0.25, 0.91, 0.16, 0.79)
    poly(
      '#b0d7db',
      0.56,
      1,
      0.68,
      0.77,
      0.71,
      0.78,
      0.66,
      0.88,
      0.83,
      0.85,
      0.94,
      0.89,
      0.78,
      0.89,
      0.68,
      0.97,
    )
    for (let i = 0; i < 25; i++) {
      const x = rand() * w,
        y = (0.74 + rand() * 0.23) * h
      line(x, y, x + (2 + rand() * 17) * u, y, '#c3e3de', u)
    }
  } else if (theme !== 'nebula') {
    const sunny = theme === 'city',
      sx = w * (sunny ? 0.74 : 0.22),
      sy = h * (sunny ? 0.38 : 0.27),
      rad = (sunny ? 36 : 24) * u
    const glow = c.createRadialGradient(sx, sy, 0, sx, sy, rad * 3.5)
    glow.addColorStop(0, 'rgba(255,244,193,.67)')
    glow.addColorStop(1, 'rgba(255,238,194,0)')
    c.fillStyle = glow
    c.fillRect(sx - rad * 3.5, sy - rad * 3.5, rad * 7, rad * 7)
    ellipse(sx, sy, rad, rad, sunny ? '#ffe9bd' : '#e7f7e2')
    // Broad layered cloud strokes, never competing with the foreground rope.
    for (let i = 0; i < 16; i++) {
      const x = rand() * w,
        y = h * (0.1 + 0.34 * rand()),
        rw = (16 + 42 * rand()) * u
      ellipse(
        x,
        y,
        rw,
        (1 + rand() * 2.2) * u,
        sunny ? 'rgba(252,210,188,.43)' : 'rgba(239,251,249,.52)',
      )
    }
    ridges(edge - h * 0.09, h * 0.035, sunny ? '#b69ba5' : '#9bbfc5', 1)
    ridges(edge - h * 0.04, h * 0.038, sunny ? '#9d8593' : '#80abb2', 3)
    if (sunny) {
      for (let layer = 0; layer < 2; layer++) {
        let x = -15
        while (x < w) {
          const bw = (10 + 19 * rand()) * u,
            bh = (12 + rand() * 39 + rand() * 36) * u
          const y = edge + layer * h * 0.05,
            top = y - bh
          c.fillStyle = layer ? '#786c80' : '#a48d97'
          c.fillRect(x, top, bw, bh)
          c.fillStyle = layer ? '#897c8b' : '#ae97a2'
          c.fillRect(x, top, bw * 0.16, bh)
          if (rand() < 0.35) {
            c.fillStyle = layer ? '#786c80' : '#a48d97'
            c.fillRect(x + bw * 0.19, top - 5 * u, bw * 0.5, 5 * u)
          }
          c.fillStyle = 'rgba(255,223,169,.58)'
          for (let row = 1; row < bh / (7 * u); row++)
            for (let col = 1; col < bw / (6 * u); col++)
              if (rand() > 0.57) c.fillRect(x + col * 5 * u, top + row * 6 * u, 2 * u, 1.6 * u)
          x += bw + (2 + rand() * 5) * u
        }
      }
      const x = w * 0.19,
        y = edge + h * 0.05,
        tw = 24 * u,
        th = 142 * u
      for (const sign of [-1, 1]) {
        c.strokeStyle = '#966e70'
        c.lineWidth = 4 * u
        c.beginPath()
        c.moveTo(x + sign * tw, y)
        c.quadraticCurveTo(x + sign * tw * 0.22, y - th * 0.5, x, y - th)
        c.stroke()
      }
      for (let i = 1; i < 9; i++) {
        const b = i / 10,
          wid = tw * Math.pow(1 - b, 1.85)
        line(x - wid, y - th * b, x + wid, y - th * (b + 0.074), '#a98883', 1.4 * u)
        line(x + wid, y - th * b, x - wid, y - th * (b + 0.074), '#a98883', 1.4 * u)
      }
      c.fillStyle = '#805f68'
      c.fillRect(x - 9 * u, y - th * 0.52, 18 * u, 5 * u)
      line(x, y - th * 0.92, x, y - th * 1.17, '#80626c', 1.5 * u)
    } else {
      c.fillStyle = '#81b8bd'
      c.fillRect(0, edge, w, h - edge)
      for (let i = 0; i < 80; i++) {
        const x = rand() * w,
          y = edge + rand() * h * 0.27
        line(x, y, x + (4 + rand() * 36) * u, y, 'rgba(215,241,217,.58)', 0.8 * u)
      }
      const dx = w * 0.8,
        dy = edge + 4 * u
      for (const shift of [0, 40]) {
        const x = dx + shift * u,
          col = '#688f92'
        line(x, dy, x, dy - 67 * u, col, 3 * u)
        line(x - 36 * u, dy - 39 * u, x + 18 * u, dy - 74 * u, col, 3 * u)
        line(x, dy - 53 * u, x + 18 * u, dy - 74 * u, col, 1.5 * u)
        line(x - 31 * u, dy - 41 * u, x - 31 * u, dy - 16 * u, col, 1 * u)
      }
      const x = w * 0.13,
        y = edge + 3 * u
      c.fillStyle = '#6e9999'
      c.fillRect(x - 18 * u, y, 36 * u, 3 * u)
      c.fillStyle = '#f5ead7'
      c.beginPath()
      c.moveTo(x - 6 * u, y)
      c.lineTo(x - 3 * u, y - 36 * u)
      c.lineTo(x + 3 * u, y - 36 * u)
      c.lineTo(x + 6 * u, y)
      c.fill()
      c.fillStyle = '#ae766a'
      c.fillRect(x - 4.5 * u, y - 19 * u, 9 * u, 7 * u)
      c.fillRect(x - 5 * u, y - 36 * u, 10 * u, 4 * u)
    }
  } else {
    for (let i = 0; i < 130; i++) {
      const x = rand() * w,
        y = rand() * edge,
        r = (0.4 + rand() * 1.0) * u
      ellipse(x, y, r, r, 'rgba(222,237,255,' + (0.25 + rand() * 0.6) + ')')
    }
    const x = w * 0.77,
      y = h * 0.24,
      r = 30 * u
    c.save()
    c.translate(x, y)
    c.rotate(-0.32)
    c.strokeStyle = 'rgba(174,193,245,.75)'
    c.lineWidth = 3 * u
    c.beginPath()
    c.ellipse(0, 0, r * 1.65, r * 0.34, 0, 0, TAU)
    c.stroke()
    const planet = c.createLinearGradient(-r, -r, r, r)
    planet.addColorStop(0, '#c2c6f9')
    planet.addColorStop(0.6, '#7c8dbb')
    planet.addColorStop(1, '#464c79')
    c.fillStyle = planet
    c.beginPath()
    c.arc(0, 0, r, 0, TAU)
    c.fill()
    c.beginPath()
    c.ellipse(0, 0, r * 1.65, r * 0.34, 0, 0, Math.PI)
    c.stroke()
    c.restore()
    ridges(edge - h * 0.025, h * 0.036, '#45496b', 1)
    ridges(edge + h * 0.025, h * 0.028, '#373e60', 3)
    for (let i = 0; i < 26; i++) {
      const xx = rand() * w,
        yy = edge + rand() * 0.06 * h,
        ht = (12 + rand() ** 2 * 78) * u,
        b = (5 + rand() * 9) * u
      c.beginPath()
      c.moveTo(xx - b, yy)
      c.lineTo(xx + 2 * u, yy - ht)
      c.lineTo(xx + b, yy)
      c.fillStyle = '#687698'
      c.fill()
      c.beginPath()
      c.moveTo(xx + 2 * u, yy - ht)
      c.lineTo(xx + b, yy)
      c.lineTo(xx, yy)
      c.fillStyle = '#424c73'
      c.fill()
      line(xx - b, yy, xx + 2 * u, yy - ht, 'rgba(143,229,217,.65)', 1 * u)
    }
  }
  const tex = new T.CanvasTexture(cv)
  tex.colorSpace = T.SRGBColorSpace
  tex.generateMipmaps = false
  tex.minFilter = T.LinearFilter
  return tex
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
    new T.MeshBasicMaterial({ color: 0xffffff, side: T.DoubleSide }),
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
    this.shadow = new T.Mesh(
      new T.CircleGeometry(1, 40),
      new T.MeshBasicMaterial({
        color: 0x132636,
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
      aim(a.upper, a.sign * 0.21, -0.96, -0.13 + breath - 0.08 * sw * taut)
      aim(
        a.fore,
        a.sign * (0.52 + 0.13 * cw * taut),
        -0.2 + cw * 0.32 * taut,
        0.78 + sw * 0.27 * taut,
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
          thick = grip ? 0.022 : 0.011
        world
          .copy(p)
          .addScaledVector(this.normal, Math.cos(a) * thick)
          .addScaledVector(this.binormal, Math.sin(a) * thick)
        positions.setXYZ(i * CABLE_SIDES + j, world.x, world.y, world.z)
      }
    }
    positions.needsUpdate = true
    this.shadow.material.opacity = 0.27 - lift * 0.28
    this.shadow.scale.set(0.36 + lift * 0.09, 0.18 + lift * 0.06, 1)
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
    this.camera.position.set(7 * Math.sin(yaw), 2.51, 7 * Math.cos(yaw))
    this.camera.lookAt(0, 1.15, 0)
    const height = Math.max(3.4, (this.actors.length > 1 ? 4.35 : 2.05) / aspect)
    this.camera.left = (-height * aspect) / 2
    this.camera.right = -this.camera.left
    this.camera.top = height / 2
    this.camera.bottom = -this.camera.top
    this.camera.updateProjectionMatrix()
    this.renderer.setSize(w, h, false)
    const next = backdrop(this.theme, w, h)
    this.scene.background = next
    this.background?.dispose()
    this.background = next
    this.renderer.render(this.scene, this.camera)
  }
  configure(heroes: HeroId[], theme: RopeTheme): Promise<void> {
    if (this.disposed) return Promise.resolve()
    if (heroes.length !== 1 && heroes.length !== 2)
      throw new RangeError('跳绳场地只能容纳一或两位英雄')
    if (this.theme !== theme) {
      this.theme = theme
      this.applyTheme()
      this.resize()
    }
    const key = heroes.join(':')
    if (key === this.requested) return this.loading
    this.requested = key
    const generation = ++this.generation
    this.loading = this.loadRoster([...heroes], generation)
    return this.loading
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
    this.background?.dispose()
    this.scene.background = null
    this.renderer.dispose()
    this.renderer.forceContextLoss()
    this.renderer.domElement.remove()
  }
}
