import assert from 'node:assert/strict'
import { test } from 'node:test'
import { RopeMotionCounter, startRopeCamera } from '../src/games/ultraman-rope/motion.ts'
import type { RopePose } from '../src/games/ultraman-rope/motion'
import type { PoseLandmark } from '../src/games/ultraman/types'

interface Frame {
  x?: number
  angle?: number
  size?: number
  aspect?: number
  rise?: number
  plane?: 'side' | 'depth' | 'line'
  right?: boolean
  rightAngle?: number
}
function pose({
  x = 0.5,
  angle,
  size = 0.23,
  aspect = 1,
  rise = 0,
  plane = 'depth',
  right = true,
  rightAngle,
}: Frame = {}) {
  const points: PoseLandmark[] = Array.from({ length: 33 }, () => ({
    x: 1 - x,
    y: 0.5,
    visibility: 0,
  }))
  for (const i of [0, 1] as const) {
    const side = i ? 1 : -1
    const phase = i === 0 ? angle : right ? (rightAngle ?? angle) : undefined
    const dy = phase !== undefined ? Math.sin(phase) * size * 0.22 : 0
    const dx = phase !== undefined ? (Math.cos(phase) * size * 0.16) / aspect : 0
    const put = (n: number, width: number, y: number, z = 0) =>
      (points[n + i] = {
        x: 1 - x + (side * width * size) / aspect,
        y: 0.24 - rise + y * size,
        z,
        visibility: 0.99,
      })
    put(11, 0.3, 0)
    put(13, 0.4, 0.8)
    put(15, 0.53, 0.79, (-0.19 * size) / aspect + (plane === 'depth' ? dx : 0))
    points[15 + i]!.y += dy
    if (plane === 'side') points[15 + i]!.x += side * dx
    put(23, 0.25, 1)
    put(27, 0.24, 2.48)
  }
  points[0] = { x: 1 - x, y: 0.24 - rise - size * 0.32, visibility: 0.99 }
  return { mirroredCenterX: x, landmarks: points }
}
function setup(players: 1 | 2 = 1, aspect = 1, sampleMs = 40) {
  let now = 0
  const jumps: [number, number][] = []
  const statuses: string[] = []
  const heroes: number[] = []
  const motion: (RopePose | null)[] = []
  const counter = new RopeMotionCounter({
    players,
    onMotion: (slot, frame) => {
      motion[slot] = frame
    },
    onJump: (p, turns) => jumps.push([p, turns]),
    onStatus: (s) => statuses.push(s),
    onHeroGesture: (p) => heroes.push(p),
  })
  const frames = (poses: ReturnType<typeof pose>[], n = 1) => {
    for (let i = 0; i < n; i++) counter.frame(poses, (now += sampleMs), aspect)
  }
  const spin = (
    turns: number,
    fn: (angle: number) => ReturnType<typeof pose>[],
    framesPerTurn = 18,
  ) => {
    for (let i = 0; i <= framesPerTurn * turns; i++) frames(fn((i * 2 * Math.PI) / framesPerTurn))
  }
  return { frames, spin, jumps, statuses, heroes, motion }
}

test('default scores coordinated depth cycles in place, not jumps alone, a held pose, a single hand, or vertical pumping', () => {
  const { frames, spin, jumps, statuses } = setup()
  frames([pose()], 15)
  assert.deepEqual(statuses, ['calibrating', 'ready'])
  spin(3, (angle) => [pose({ rise: Math.max(0, Math.sin(angle)) * 0.04 })])
  spin(3, (angle) => [pose({ angle, right: false })])
  spin(3, (angle) => [pose({ angle, plane: 'line' })])
  frames([pose()], 20)
  assert.deepEqual(jumps, [])
  spin(4, (angle) => [pose({ angle })])
  assert.ok(jumps.length >= 3 && jumps.length <= 4, JSON.stringify(jumps))
  assert.ok(jumps.every(([p, turns]) => p === 0 && turns === 1))
  const count = jumps.length
  frames([pose()], 40)
  assert.equal(jumps.length, count)
})

test('quiet counts two arms without jumping in a narrow portrait frame, with feet out of frame', () => {
  const aspect = 9 / 16
  const { frames, spin, jumps } = setup(1, aspect)
  const cropped = (angle?: number) => {
    const p = pose({ angle, plane: 'side', size: 0.33, aspect })
    p.landmarks[27]!.y = 1.05
    p.landmarks[28]!.y = 1.05
    return p
  }
  frames([cropped()], 15)
  spin(4, (angle) => [cropped(angle + Math.PI / 2)])
  assert.ok(jumps.length >= 3 && jumps.length <= 4, JSON.stringify(jumps))
})

test('two players preserve mirrored lane identity despite pose result ordering; tracking loss clears partial swings', () => {
  const { frames, spin, jumps, statuses } = setup(2)
  frames([pose({ x: 0.72 }), pose({ x: 0.28 })], 14)
  spin(3, (angle) => [pose({ x: 0.72 }), pose({ x: 0.28, angle })])
  assert.ok(jumps.length >= 2)
  assert.ok(jumps.every(([player]) => player === 0))
  frames([], 6)
  assert.equal(statuses.at(-1), 'lost')
  const count = jumps.length
  frames([pose({ x: 0.28 }), pose({ x: 0.72 })], 14)
  assert.equal(statuses.at(-1), 'ready')
  spin(3, (angle) => [pose({ x: 0.28 }), pose({ x: 0.72, angle })])
  assert.ok(jumps.length >= count + 2)
  assert.ok(jumps.slice(count).every(([player]) => player === 1))
})

test('two projection planes do not duplicate rewards; never claim sensed double-under', () => {
  const { frames, spin, jumps } = setup()
  frames([pose()], 15)
  spin(6, (angle) => {
    const p = pose({ angle, plane: 'side' })
    for (const i of [15, 16] as const) p.landmarks[i]!.z! += 0.04 * Math.cos(angle)
    return [p]
  })
  assert.ok(jumps.length >= 5 && jumps.length <= 6, JSON.stringify(jumps))
  assert.ok(jumps.every(([, turns]) => turns === 1))
})

test('low confidence, cropped wrists, and overlapping lane occupants never score', () => {
  const { frames, spin, jumps, statuses } = setup(2)
  frames([pose({ x: 0.28 }), pose({ x: 0.72 })], 15)
  spin(3, (angle) => {
    const partial = pose({ x: 0.28, angle })
    partial.landmarks[15]!.visibility = 0.25
    const cropped = pose({ x: 0.72, angle })
    cropped.landmarks[16]!.x = 1.01
    return [partial, cropped]
  })
  assert.ok(statuses.includes('lost'))
  spin(3, (angle) => [pose({ x: 0.28, angle }), pose({ x: 0.34, angle })])
  assert.deepEqual(jumps, [])
})

test('arms turning in opposite directions are rejected; a whole turn works with eight camera samples per turn', () => {
  const { frames, spin, jumps } = setup()
  frames([pose()], 14)
  spin(4, (angle) => [pose({ angle, rightAngle: -angle })])
  assert.deepEqual(jumps, [])
  frames([pose()], 12)
  spin(4, (angle) => [pose({ angle })], 8)
  assert.ok(jumps.length >= 3 && jumps.length <= 4, JSON.stringify(jumps))
})

test('a budget-limited mobile camera still counts a smooth 400 ms turn sampled at roughly 15 Hz', () => {
  const { frames, spin, jumps } = setup(1, 1, 67)
  frames([pose()], 12)
  spin(5, (angle) => [pose({ angle })], 6)
  assert.ok(jumps.length >= 4 && jumps.length <= 5, JSON.stringify(jumps))
})

test('two verified airborne cycles in one flight score a double when both feet land; one hand or absent feet cannot', () => {
  const { frames, spin, jumps } = setup(2, 1, 20)
  frames([pose({ x: 0.28 }), pose({ x: 0.72 })], 30)
  spin(
    2.25,
    (angle) => {
      const a = pose({ x: 0.28, angle, rise: 0.045 })
      const b = pose({ x: 0.72, angle, rise: 0.045 })
      b.landmarks[27]!.visibility = 0.2
      return [b, a]
    },
    11,
  )
  assert.ok(jumps.length >= 1, JSON.stringify(jumps))
  assert.ok(
    jumps.every(([p, turns]) => p === 1 && turns === 1),
    JSON.stringify(jumps),
  )
  frames([pose({ x: 0.28 }), pose({ x: 0.72 })], 7)
  assert.deepEqual(
    jumps.filter(([p]) => p === 0),
    [[0, 2]],
  )
})

test('one turn in a grounded-to-grounded jump is a single', () => {
  const { frames, spin, jumps } = setup(1, 1, 20)
  frames([pose()], 35)
  spin(1.25, (angle) => [pose({ angle, rise: 0.045 })], 11)
  frames([pose()], 5)
  assert.deepEqual(jumps, [[0, 1]])
})

test('a single visible floor contact splits adjacent hops instead of falsely combining their rotations', () => {
  const { frames, jumps } = setup(1, 1, 20)
  frames([pose()], 30)
  for (let i = 0; i < 28; i++) {
    frames([pose({ angle: (i * 2 * Math.PI) / 11, rise: i === 13 ? 0 : 0.045 })])
  }
  frames([pose()], 4)
  assert.equal(jumps.length, 2)
  assert.ok(jumps.every(([, turns]) => turns === 1))
})

test('small bilateral image-plane forearm strokes paired with a true landing score; pumping only vertically does not', () => {
  const { frames, jumps } = setup()
  frames([pose()], 22)
  function attempt(withLateralTravel: boolean) {
    for (let i = 0; i <= 13; i++) {
      const raised = Math.sin((i * Math.PI) / 13)
      const p = pose({ rise: raised * 0.045 })
      for (const arm of [0, 1] as const) {
        const wrist = p.landmarks[15 + arm]!
        wrist.y += 0.07 * raised
        if (withLateralTravel) wrist.x += (arm ? -1 : 1) * 0.026 * raised
      }
      frames([p])
    }
    frames([pose()], 9)
  }
  attempt(false)
  assert.deepEqual(jumps, [])
  attempt(true)
  assert.deepEqual(jumps, [[0, 1]])
})

test('planted knee bends only score after returning upright, without selecting another mode', () => {
  const squat = () => {
    const p = pose()
    for (const i of [0, 11, 12, 13, 14, 15, 16, 23, 24]) p.landmarks[i]!.y += 0.06
    return p
  }
  const { frames, jumps } = setup()
  frames([pose()], 20)
  frames([squat()], 14)
  assert.deepEqual(jumps, [])
  frames([pose()], 7)
  assert.deepEqual(jumps, [[0, 1]])
  const partial = squat()
  partial.landmarks[27]!.visibility = 0.1
  frames([partial], 15)
  frames([pose()], 7)
  assert.deepEqual(jumps, [[0, 1]])
})

test('stretching both hands above the head changes each player once; brief, bent or single-arm raises are ignored', () => {
  const { frames, heroes, jumps } = setup(2)
  const overhead = (x: number, both = true, bent = false) => {
    const p = pose({ x })
    for (const i of both ? [0, 1] : [0]) {
      const s = p.landmarks[11 + i]!
      const e = p.landmarks[13 + i]!
      const w = p.landmarks[15 + i]!
      Object.assign(e, { x: s.x, y: s.y - 0.085 })
      Object.assign(w, { x: s.x + (bent ? 0.14 : 0), y: s.y - 0.17 })
    }
    return p
  }
  frames([pose({ x: 0.28 }), pose({ x: 0.72 })], 14)
  frames([overhead(0.28), overhead(0.72, false)], 6)
  frames([pose({ x: 0.28 }), overhead(0.72, true, true)], 15)
  assert.deepEqual(heroes, [])
  frames([overhead(0.72), overhead(0.28)], 22)
  assert.deepEqual(heroes, [0, 1])
  frames([pose({ x: 0.28 }), overhead(0.72)], 4)
  frames([overhead(0.72), overhead(0.28)], 18)
  assert.deepEqual(heroes, [0, 1, 0])
  assert.deepEqual(jumps, [])
})

test('camera: pre-aborted initialization never touches navigator, the video or pose assets', async () => {
  const controller = new AbortController()
  controller.abort()
  const video = {} as HTMLVideoElement
  await assert.rejects(
    startRopeCamera(video, { players: 1, onJump() {}, signal: controller.signal }),
    { name: 'AbortError' },
  )
  assert.equal(video.srcObject, undefined)
})

test('feet and wrists reach the stage before the first score, and tracking loss lowers the actor', () => {
  const { frames, jumps, motion } = setup()
  frames([pose()], 20)
  frames([pose({ rise: 0.045, angle: 0.6 })])
  assert.ok(motion[0] && motion[0].lift > 0)
  assert.deepEqual(jumps, [])
  frames([])
  assert.equal(motion[0], null)
})

test('双脚贴地时，实测三维膝角仍驱动缓冲姿势，单独改变关节角不会加分', () => {
  const measured = pose()
  for (const knee of [25, 26]) Object.assign(measured.landmarks[knee]!, { y: 0.63, visibility: 0.99 })
  const world = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0 }))
  const input = { ...measured, worldLandmarks: world }
  world[23]!.y = world[24]!.y = -1
  const seen: number[] = []
  const counter = new RopeMotionCounter({
    players: 1, onJump: () => assert.fail('膝角不能触发计数'),
    onMotion: (_, motion) => { if (motion) seen.push(motion.bend) },
  })
  for (let i = 0; i <= 20; i++) {
    const angle = i * Math.PI / 60
    for (const foot of [27, 28]) {
      world[foot]!.y = Math.cos(angle)
      world[foot]!.z = Math.sin(angle)
    }
    counter.frame([input], i * 40)
  }
  assert.ok(Math.abs(seen.at(-1)! - Math.PI / 3) < 1e-8)
})

test('walking with alternating support and opposing arm swings does not count in either lane', () => {
  const { frames, jumps } = setup(2)
  frames([pose({ x: 0.25 }), pose({ x: 0.75 })], 20)
  for (let f = 0; f < 140; f++) {
    const a = (f * Math.PI) / 9
    const walk = (x: number) => {
      const p = pose({
        x: x + 0.04 * Math.sin(a / 4),
        rise: 0.006 * (1 - Math.cos(2 * a)),
        angle: a,
        rightAngle: a + Math.PI,
        plane: 'line',
      })
      p.landmarks[27]!.y = 0.81 - 0.035 * Math.max(0, Math.sin(a))
      p.landmarks[28]!.y = 0.81 - 0.035 * Math.max(0, -Math.sin(a))
      return p
    }
    frames([walk(0.25), walk(0.75)])
  }
  assert.deepEqual(jumps, [])
})

test('two 160 ms rotations fit one airborne interval at a 31 Hz camera cadence', () => {
  const { frames, spin, jumps } = setup(1, 1, 32)
  frames([pose()], 20)
  spin(2.4, (angle) => [pose({ angle, rise: 0.06 })], 5)
  frames([pose()], 5)
  assert.deepEqual(jumps, [[0, 2]])
})

test('双摇第二圈和落地在同一摄像帧完成时计两次过绳', () => {
  const grounded = setup(1, 1, 20)
  const airborne = setup(1, 1, 20)
  for (const counter of [grounded, airborne]) counter.frames([pose()], 30)
  for (let frame = 0; frame < 28; frame++) {
    const angle = frame * 2 * Math.PI / 11
    grounded.frames([pose({ angle })])
    const landed = grounded.jumps.length === 2
    airborne.frames([pose({ angle, rise: landed ? 0 : 0.045 })])
    if (landed) break
  }
  assert.deepEqual(grounded.jumps, [[0, 1], [0, 1]])
  assert.deepEqual(airborne.jumps, [[0, 2]])
})

test('已完整观察到的连续快速双手转圈逐圈入账', () => {
  const { frames, spin, jumps } = setup(1, 1, 20)
  frames([pose()], 30)
  spin(8.25, (angle) => [pose({ angle })], 8)
  assert.equal(jumps.length, 8)
})

test('低帧率下上升沿和单帧腾空峰值能区分连续轻跳，左右摆幅可不同', () => {
  const { frames, jumps } = setup(1, 1, 80)
  frames([pose()], 10)
  for (let repeat = 0; repeat < 3; repeat++) {
    for (const [hip, feet, swing] of [
      [0, 0, 0], [0, 0, 0.5], [0.08, 0.05, 1], [0.18, 0.1, 0.9], [0.06, 0, 0.3], [0, 0, 0],
    ] as const) {
      const input = pose({ rise: hip * 0.23 })
      for (const side of [0, 1]) {
        input.landmarks[27 + side]!.y += (hip - feet) * 0.23
        input.landmarks[15 + side]!.y += swing * 0.035
        input.landmarks[15 + side]!.x += swing * (side ? 0.021 : -0.009)
      }
      frames([input])
    }
  }
  assert.deepEqual(jumps, [[0, 1], [0, 1], [0, 1]])
})

test('手腕短暂遮挡可衔接一圈，站区冲突会作废当前动作', () => {
  const { frames, jumps } = setup(2)
  frames([pose({ x: 0.25 })], 12)
  for (const conflict of [false, true]) {
    for (let frame = 0; frame < 21; frame++) {
      const player = pose({ x: 0.25, angle: frame * Math.PI / 9 })
      if (frame === 8) {
        if (conflict) {
          frames([player, pose({ x: 0.34 })])
          continue
        }
        player.landmarks[15]!.visibility = 0.1
      }
      frames([player])
    }
    frames([pose({ x: 0.25 })], 15)
  }
  assert.deepEqual(jumps, [[0, 1]])
})
