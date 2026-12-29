import test from 'node:test'
import assert from 'node:assert/strict'
import { mission, sectors } from '../src/games/super-wings/combat.ts'
import { calibration, gesture, hidSample, neutral } from '../src/games/super-wings/controls.ts'
import { batchHull } from '../src/games/super-wings/batch.ts'
import { aircraft } from '../src/games/super-wings/aircraft.ts'
import * as T from 'three'

test('展臂、胸前交叉连射、升降和头顶交叉大招互斥', () => {
  const pts = Array.from({ length: 17 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 1 }))
  pts[11]!.x = 0.6
  pts[12]!.x = 0.4
  const a = pts[15]!,
    b = pts[16]!
  a.x = 0.9
  b.x = 0.1
  a.y = b.y = 0.44
  const flight = gesture(pts, 1, neutral())!
  assert.ok(flight.y < 0 && !flight.fire)
  a.z = b.z = 0.15
  assert.ok(gesture(pts, 1, flight)?.turbo)
  a.x = 0.56
  b.x = 0.44
  a.y = b.y = 0.6
  pts[11]!.y = 0.45
  pts[12]!.y = 0.55
  assert.ok(!gesture(pts, 1, flight)?.fire)
  a.x = 0.42
  b.x = 0.58
  const fire = gesture(pts, 1, flight)!
  assert.ok(fire.fire && fire.x > 0 && !fire.turbo)
  assert.equal(fire.y, flight.y)
  a.y = b.y = 0.18
  assert.ok(gesture(pts, 1, fire)?.special)
  a.x = 0.6
  b.x = 0.4
  const up = gesture(pts, 1, fire)!
  assert.ok(up.y === -1 && !up.fire && !up.special && !up.turbo)
  a.y = b.y = 0.84
  const down = gesture(pts, 1, up)!
  assert.ok(down.y === 1 && !down.fire && !down.special && !down.turbo)
  a.visibility = 0.1
  assert.equal(gesture(pts, 1, fire), null)
})
test('镜像和不同宽高比下，胸前交叉可连射，并手或放下时停火', () => {
  for (const aspect of [9 / 16, 16 / 9])
    for (const side of [-1, 1]) {
      const p = Array.from({ length: 17 }, () => ({ x: 0.5, y: 0.5 }))
      p[11]!.x += side * 0.1
      p[12]!.x -= side * 0.1
      p[15]!.x -= side * 0.06
      p[16]!.x += side * 0.06
      p[15]!.y = p[16]!.y = 0.5 + 0.08 * aspect
      const fire = gesture(p, aspect, neutral())!
      assert.equal(fire.fire, true)
      p[15]!.x = p[16]!.x = 0.5
      assert.ok(!gesture(p, aspect, fire)?.fire)
      p[15]!.y = p[16]!.y = 0.5 + 0.22 * aspect
      assert.equal(gesture(p, aspect, fire)?.y, 1)
    }
})
test('横握摇杆实际轴、去抖和自选键位', () => {
  const cal = calibration(false)
  function press(axes: number[], index: number) {
    const buttons = Array.from({ length: 6 }, (_, i) => i === index)
    cal.sample({ axes, buttons })
    cal.sample({ axes, buttons })
    cal.sample({ axes, buttons: [] })
  }
  press([0, 0], 4)
  press([0, 0.1], 4)
  assert.match(cal.hint, /太小/)
  press([0, 1], 4)
  press([0, 1], 4)
  assert.match(cal.hint, /前推/)
  press([-1, 0], 4)
  press([0, 0], 3)
  press([0, 0], 0)
  assert.ok(cal.ready)
  assert.deepEqual(cal.sample({ axes: [-1, 1], buttons: [true, false, false, true, true] }), {
    x: 1,
    y: 1,
    fire: true,
    special: true,
    turbo: true,
  })
})
test('左右手柄独立解码，倾斜校准和挥动大招', () => {
  const data = new DataView(new ArrayBuffer(48))
  data.setUint8(2, 64)
  data.setUint8(4, 129)
  assert.deepEqual(hidSample(data, true, [], false).buttons, [false, true, true])
  const cal = calibration(true)
  for (const axes of [
    [0, 0, 1],
    [0.5, 0, 0.866],
    [0, 0.5, 0.866],
  ]) {
    cal.sample(hidSample(data, false, axes, false))
    cal.sample({ axes, buttons: [] })
  }
  const cmd = cal.sample(hidSample(data, false, [0.5, 0, 0.866], true))!
  assert.ok(cmd.x > 0.99 && Math.abs(cmd.y) < 0.01 && cmd.special && cmd.fire)
})
test('红圈预警后原地受伤，冲刺免伤，耗尽生命结束', () => {
  for (const turbo of [true, false]) {
    const g = mission(0, [0], () => {})
    const p = neutral()
    for (let j = 0; j < 250; j++) {
      p.turbo = turbo && j === 205
      g.step(1 / 60, [p], [p])
    }
    assert.equal(g.crew[0]!.hp, turbo ? 5 : 4)
    p.turbo = false
    for (let j = 0; j < 1600; j++) g.step(1 / 60, [p], [p])
    assert.equal(g.result, 'lost')
  }
})
test('小爱大招消耗一次能量，全队获得护盾', () => {
  const g = mission(1, [0, 1], () => {})
  const p = neutral(),
    q = neutral()
  for (let j = 0; j < 40; j++) g.step(1 / 60, [p, q], [p, q])
  g.crew[1]!.energy = 100
  q.special = true
  g.step(1 / 60, [p, q], [p, q])
  assert.equal(g.crew[1]!.energy, 0)
  assert.ok(g.crew.every((f) => f.shield === 4))
  assert.equal(g.shots.length, 4)
})
for (const ids of [[0], [0, 1]])
  test(ids.length + '人五关均可通过，结算冻结', () => {
    for (const [level, name] of sectors.entries()) {
      const g = mission(level, ids, () => {})
      for (let j = 0; j < 3600 && !g.result; j++) {
        const input = ids.map((_, i) => ({
          ...neutral(),
          x: Math.sin(j / 37),
          y: Math.sin(j / 24),
          fire: true,
          special: g.crew[i]!.energy === 100 && j % 10 === 0,
        }))
        g.step(1 / 60, input, input)
      }
      assert.equal(g.result, 'won', name)
      assert.equal(g.kills, level === 4 ? (ids.length === 1 ? 7 : 9) : ids.length === 1 ? 12 : 16)
      const time = g.time
      g.step(0.1, [], [])
      assert.equal(g.time, time)
    }
  })
test('机身合批保持几何规模、包围盒与独立旋翼', () => {
  for (const id of ['jett', 'dizzy'] as const) {
    const { root, rotor, tail } = aircraft(id)
    function measure() {
      let meshes = 0,
        vertices = 0
      root.traverse((o) => {
        if (o instanceof T.Mesh) {
          meshes++
          vertices += o.geometry.index?.count ?? o.geometry.attributes.position.count
        }
      })
      return { meshes, vertices, bounds: new T.Box3().setFromObject(root, true) }
    }
    const before = measure()
    batchHull(root)
    const after = measure()
    assert.equal(after.vertices, before.vertices)
    assert.ok(after.meshes < before.meshes / 2)
    for (const side of ['min', 'max'] as const)
      assert.ok(after.bounds[side].distanceTo(before.bounds[side]) < 1e-5)
    if (id === 'dizzy') assert.ok(rotor.parent === root && tail.parent === root)
  }
})

test('不同帧率下连射频率一致，脱锁依然可见弹道', () => {
  const counts = [30, 60, 120].map((fps) => {
    let count = 0
    const g = mission(4, [0], (cue) => {
      if (cue === 'shot') count++
    })
    const p = { ...neutral(), fire: true }
    g.step(1 / fps, [p], [p])
    assert.equal(g.shots[0]!.target.y, -1.15)
    for (let i = 1; i < fps * 5; i++) g.step(1 / fps, [p], [p])
    return count
  })
  assert.ok(Math.max(...counts) - Math.min(...counts) <= 1, counts.join(','))
})
