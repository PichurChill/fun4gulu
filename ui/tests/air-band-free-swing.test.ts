import assert from 'node:assert/strict'
import test from 'node:test'
import {
  GuitarStrum,
  DrumStrike,
  type SwingSample,
  type SwingHit,
} from '../src/games/air-piano/free-swing.ts'

// Synthetic landmark trajectories, NOT recorded-camera or physical-device tests.
const shape = [
  [0, 0],
  [-0.3, -0.25],
  [-0.55, -0.4],
  [-0.75, -0.55],
  [-0.85, -0.7],
  [-0.4, -0.8],
  [-0.45, -1.15],
  [-0.46, -1.5],
  [-0.46, -1.8],
  [0, -0.9],
  [0, -1.3],
  [0, -1.65],
  [0, -1.95],
  [0.3, -0.8],
  [0.35, -1.2],
  [0.36, -1.5],
  [0.36, -1.75],
  [0.55, -0.65],
  [0.65, -0.95],
  [0.68, -1.2],
  [0.7, -1.4],
]
const ruler = (0.9 + Math.hypot(0.95, 0.15)) / 2
function sample(
  x: number,
  y: number,
  time: number,
  scale = 0.07,
  ox = 0.5,
  oy = 0.55,
  handedness: 'Left' | 'Right' = 'Right',
  aspect = 1,
): SwingSample {
  return {
    points: shape.map(([px, py]) => ({
      x: ox + ((px! / ruler + x) * scale) / aspect,
      y: oy + (py! / ruler + y) * scale,
      z: 0,
    })),
    time,
    handedness,
    aspect,
  }
}
function collect(detector: GuitarStrum | DrumStrike, frames: SwingSample[]) {
  return frames.flatMap((f) => {
    const h = detector.update(f)
    return h ? [h] : []
  })
}
function stroke(
  dx: number,
  dy: number,
  duration = 300,
  dt = 25,
  start = 0,
  scale = 0.07,
  ox = 0.5,
  oy = 0.55,
) {
  const frames: SwingSample[] = []
  for (let t = 0; t <= duration; t += dt)
    frames.push(sample((dx * t) / duration, (dy * t) / duration, start + t, scale, ox, oy))
  return frames
}
function bounded(hits: SwingHit[]) {
  for (const h of hits) {
    assert.ok(Number.isInteger(h.key) && h.key >= 0 && h.key < 6)
    assert.ok(h.velocity >= 0.25 && h.velocity <= 1)
  }
}
test('guitar free vertical, horizontal, diagonal sweeps in both directions', () => {
  for (const [dx, dy, dir] of [
    [0, 1.4, 1],
    [0, -1.4, -1],
    [1.4, 0, 1],
    [-1.4, 0, -1],
    [1, 1, 1],
    [-1, -1, -1],
  ]) {
    const hits = collect(new GuitarStrum(), stroke(dx!, dy!))
    assert.equal(hits.length, 1, `sweep ${dx},${dy}`)
    assert.equal(hits[0]!.direction, dir)
    bounded(hits)
  }
})
test('guitar ignores screen zone, handedness and hand size', () => {
  for (const s of [0.035, 0.07, 0.13])
    for (const [ox, oy] of [
      [0.2, 0.25],
      [0.7, 0.8],
    ])
      for (const handedness of ['Left', 'Right'] as const) {
        const hits = collect(
          new GuitarStrum(),
          stroke(0.9, 0.9, 300, 25, 0, s, ox, oy).map((f) => ({ ...f, handedness })),
        )
        assert.equal(hits.length, 1)
        assert.equal(hits[0]!.direction, 1)
      }
})
test('guitar reversal makes an up-strum, hold never repeats', () => {
  const frames = stroke(0, 1.4)
  for (let t = 325; t <= 600; t += 25) frames.push(sample(0, 1.4 - ((t - 300) / 300) * 1.4, t))
  for (let t = 625; t <= 1800; t += 25) frames.push(sample(0, 0, t))
  assert.deepEqual(
    collect(new GuitarStrum(), frames).map((h) => h.direction),
    [1, -1],
  )
})
test('guitar rest allows a new stroke on another axis', () => {
  const frames = stroke(0, 1.4)
  for (let t = 325; t <= 600; t += 25) frames.push(sample(0, 1.4, t))
  for (let t = 625; t <= 900; t += 25) frames.push(sample((-(t - 600) / 300) * 1.4, 1.4, t))
  assert.deepEqual(
    collect(new GuitarStrum(), frames).map((h) => h.direction),
    [1, -1],
  )
})
test('guitar tiny tremor and slow repositioning remain silent', () => {
  assert.equal(
    collect(
      new GuitarStrum(),
      Array.from({ length: 100 }, (_, i) =>
        sample(Math.sin(i) * 0.035, Math.cos(i) * 0.035, i * 33),
      ),
    ).length,
    0,
  )
  assert.equal(collect(new GuitarStrum(), stroke(0, 1, 3000, 50)).length, 0)
})
test('guitar faster gestures have more dynamics, not more notes', () => {
  const slow = collect(new GuitarStrum(), stroke(0, 1.2, 600))
  const fast = collect(new GuitarStrum(), stroke(0, 1.2, 150))
  assert.equal(slow.length, 1)
  assert.equal(fast.length, 1)
  assert.ok(fast[0]!.velocity > slow[0]!.velocity)
})
test('guitar count and velocity stable at 10/20/40/100 FPS', () => {
  for (const dt of [100, 50, 25, 10]) {
    const h = collect(new GuitarStrum(), stroke(0, 1.8, 400, dt))
    assert.equal(h.length, 1, `dt=${dt}`)
    assert.ok(Math.abs(h[0]!.velocity - 0.555) < 1e-6)
  }
})
test('drum only downstroke; horizontal pan and upward movement silent', () => {
  assert.equal(collect(new DrumStrike(), stroke(0, 1.5)).length, 1)
  for (const [x, y] of [
    [1.5, 0],
    [1.5, 0.15],
    [0, -1.5],
  ])
    assert.equal(collect(new DrumStrike(), stroke(x!, y!)).length, 0)
})
test('drum diagonal stroke works across offsets and hand sizes, without targets', () => {
  for (const s of [0.035, 0.07, 0.13])
    for (const [ox, oy] of [
      [0.2, 0.25],
      [0.7, 0.8],
    ]) {
      const hits = collect(new DrumStrike(), stroke(0.5, 1.4, 300, 25, 0, s, ox, oy))
      assert.equal(hits.length, 1)
      bounded(hits)
    }
})
test('drum rebound silent and rearms for next actual downstroke', () => {
  const frames = stroke(0, 1.5)
  for (let t = 325; t <= 600; t += 25) frames.push(sample(0, 1.5 - ((t - 300) / 300) * 1.5, t))
  for (let t = 625; t <= 900; t += 25) frames.push(sample(0, ((t - 600) / 300) * 1.5, t))
  for (let t = 925; t <= 2000; t += 25) frames.push(sample(0, 1.5, t))
  const hits = collect(new DrumStrike(), frames)
  assert.equal(hits.length, 2)
  assert.ok(hits.every((h) => h.direction === 1))
})
test('small drum rebound and held lower pose do not duplicate', () => {
  const frames = stroke(0, 1.5)
  for (let t = 325; t <= 1300; t += 25) frames.push(sample(0, 1.5 + Math.sin(t / 50) * 0.05, t))
  assert.equal(collect(new DrumStrike(), frames).length, 1)
})
test('drum strength changes with speed without changing the same pad', () => {
  const keys: number[] = []
  const velocities: number[] = []
  for (const speed of [2, 3.5, 5.5, 8, 12]) {
    const hits = collect(new DrumStrike(), stroke(0, speed * 0.35, 350, 25))
    assert.equal(hits.length, 1, `speed=${speed}`)
    keys.push(hits[0]!.key)
    velocities.push(hits[0]!.velocity)
  }
  assert.deepEqual(keys, [1, 1, 1, 1, 1])
  assert.ok(velocities.every((v, i) => !i || v > velocities[i - 1]!))
})
test('drum count and velocity stable at 10/20/40/100 FPS', () => {
  for (const dt of [100, 50, 25, 10]) {
    const hits = collect(new DrumStrike(), stroke(0, 2, 400, dt))
    assert.equal(hits.length, 1, `dt=${dt}`)
    assert.equal(hits[0]!.key, 1)
    assert.ok(Math.abs(hits[0]!.velocity - (0.18 + 5 / 13)) < 1e-6)
  }
})
test('finger-only curls are not arm strokes in either instrument', () => {
  for (const Detector of [GuitarStrum, DrumStrike]) {
    const frames = Array.from({ length: 50 }, (_, i) => {
      const f = sample(0, 0, i * 30)
      return {
        ...f,
        points: f.points.map((p, k) =>
          [4, 8, 12, 16, 20].includes(k) ? { ...p, y: p.y + Math.sin(i) * 0.08 } : p,
        ),
      }
    })
    assert.equal(collect(new Detector(), frames).length, 0)
  }
})
test('appearance, stale/reversed timestamps, identity change, reset silent', () => {
  for (const Detector of [GuitarStrum, DrumStrike]) {
    const d = new Detector()
    assert.equal(d.update(sample(0, 0, 0)), null)
    assert.equal(d.update(sample(0, 1, 500)), null)
    assert.equal(d.update(sample(0, 2, 490)), null)
    assert.equal(d.update(sample(0, 3, 520, 0.07, 0.5, 0.55, 'Left')), null)
    d.reset()
    assert.equal(d.update(sample(0, 0, 550)), null)
  }
})
test('invalid/collapsed samples reset; reacquisition never fires', () => {
  for (const Detector of [GuitarStrum, DrumStrike]) {
    const d = new Detector()
    d.update(sample(0, 0, 0))
    for (const bad of [
      { ...sample(0, 0, 30), points: [] },
      { ...sample(0, 0, 60), time: NaN },
      { ...sample(0, 0, 90), points: Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5, z: 0 })) },
      {
        ...sample(0, 0, 120),
        points: Array.from({ length: 21 }, () => ({ x: NaN, y: 0.5, z: 0 })),
      },
    ])
      assert.equal(d.update(bad), null)
    assert.equal(d.update(sample(0, 2, 150)), null)
    assert.equal(d.update(sample(0, 2, 175)), null)
  }
})
test('teleport and abrupt scale change silently re-baseline', () => {
  for (const Detector of [GuitarStrum, DrumStrike]) {
    const d = new Detector()
    d.update(sample(0, 0, 0))
    assert.equal(d.update(sample(0, 8, 30)), null)
    assert.equal(d.update(sample(0, 9, 60, 0.15)), null)
  }
})

test('irregular frame timing still recognizes exactly one complete stroke', () => {
  const times = [0, 16, 66, 99, 180, 212, 260, 370, 400]
  for (const Detector of [GuitarStrum, DrumStrike]) {
    const hits = collect(
      new Detector(),
      times.map((t) => sample(0, (t / 400) * 2, t)),
    )
    assert.equal(hits.length, 1)
    bounded(hits)
  }
})
test('sub-threshold arm pulses never fire, even if their speed is high', () => {
  for (const Detector of [GuitarStrum, DrumStrike]) {
    const frames = Array.from({ length: 80 }, (_, i) => sample(0, i % 2 ? 0.09 : 0, i * 25))
    assert.equal(collect(new Detector(), frames).length, 0)
  }
})
test('fresh tracking after a loss permits a new real gesture without a phantom first beat', () => {
  for (const Detector of [GuitarStrum, DrumStrike]) {
    const detector = new Detector()
    assert.equal(collect(detector, stroke(0, 1.5)).length, 1)
    assert.equal(detector.update({ ...sample(0, 0, 325), points: [] }), null)
    const recovered = collect(detector, stroke(0, 1.5, 300, 25, 500))
    assert.equal(recovered.length, 1)
  }
})
test('guitar voicing derives from finger curl and is independent of camera position', () => {
  const keys: number[] = []
  for (const reach of [0.7, 1.05, 1.4, 1.75, 2.1]) {
    const frames = stroke(0, 1.4).map((f) => ({
      ...f,
      points: f.points.map((p, i) =>
        i === 8 ? { ...p, x: f.points[0]!.x, y: f.points[0]!.y - reach * 0.07 } : p,
      ),
    }))
    keys.push(collect(new GuitarStrum(), frames)[0]!.key)
  }
  assert.deepEqual(keys, [0, 1, 2, 3, 4])
})

function oscillate(rate: number, fps: number, phase: number, drum: boolean) {
  const samples: SwingSample[] = []
  const period = (1000 / rate) * (drum ? 1 : 2)
  for (let time = 0; time < 2000 + 1e-8; time += 1000 / fps) {
    const progress = (1 - Math.cos(((time + phase) / period) * 2 * Math.PI)) / 2
    samples.push(sample(0, progress * 0.65, time))
  }
  return samples
}

test('guitar recognizes each rapidly reversing stroke through phase changes and 20–30 fps', () => {
  for (const fps of [20, 24, 30])
    for (const phase of [0, 4, 8, 12, 16, 20, 24, 28, 32]) {
      const hits = collect(new GuitarStrum(), oscillate(12, fps, phase, false))
      assert.equal(hits.length, 24, `fps=${fps}, phase=${phase}`)
      assert.ok(hits.every(({ direction }, i) => i === 0 || direction === -hits[i - 1]!.direction))
    }
})

test('drum interprets fast single-hand rolls without sounding the return', () => {
  for (const fps of [20, 24, 30])
    for (const phase of [0, 4, 8, 12, 16, 20, 24, 28, 32]) {
      const hits = collect(new DrumStrike(), oscillate(6, fps, phase, true))
      assert.equal(hits.length, 12, `fps=${fps}, phase=${phase}`)
      assert.ok(hits.every(({ direction }) => direction === 1))
    }
})

test('front drums and both upper cymbals are tied to a player-relative position, not the display', () => {
  const zones = [
    { x: 0, y: 0.82, key: 0 },
    { x: -0.54, y: 0, key: 1 },
    { x: -0.98, y: -1.06, key: 2 },
    { x: 0.98, y: 0, key: 3 },
    { x: 0.98, y: -1.06, key: 5 },
  ]
  for (const aspect of [0.7, 1, 1.78])
    for (const [ox, oy, scale] of [
      [0.25, 0.36, 0.055],
      [0.73, 0.64, 0.07],
    ] as const) {
      for (const { x, y, key } of zones) {
        const s = (dx: number, dy: number, time: number) =>
          sample(dx, dy, time, scale, ox, oy, 'Right', aspect)
        const detector = new DrumStrike()
        assert.equal(detector.update(s(0, 0, 0)), null)
        // Lift/slide to another zone, then wait there, without sounding either cymbal.
        for (let i = 1; i <= 10; i++)
          assert.equal(detector.update(s((x * i) / 10, (y * i) / 10, i * 150)), null)
        assert.equal(detector.update(s(x, y, 1650)), null)
        const hits = collect(detector, [
          s(x, y + 0.2, 1683),
          s(x, y + 0.43, 1716),
          s(x, y + 0.64, 1749),
        ])
        assert.equal(hits.length, 1, `pad ${key}, aspect ${aspect}`)
        assert.equal(hits[0]!.key, key)
        assert.equal(detector.update(s(x, y, 1782)), null, 'return from cymbal must stay silent')
      }
    }
})

test('rapid tremor and slow drumming drift do not trigger hits', () => {
  for (const Detector of [GuitarStrum, DrumStrike]) {
    const tremor = oscillate(10, 30, 0, true).map((s) => ({
      ...s,
      points: s.points.map((p, i) => ({
        ...p,
        y: sample(0, 0, s.time).points[i]!.y + (p.y - sample(0, 0, s.time).points[i]!.y) * 0.22,
      })),
    }))
    assert.equal(collect(new Detector(), tremor).length, 0)
    assert.equal(collect(new Detector(), stroke(0, 1, 2400, 30)).length, 0)
  }
})
