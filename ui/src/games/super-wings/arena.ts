import * as T from 'three'
import { cluster } from './coast'
import { location, type Battle } from './combat'
import { viewHeight, type Point } from './flight'

function drone(boss: boolean) {
  const body = new T.Group()
  const { add, finish, cone, cube } = cluster(body)
  const ink = 0x211343,
    armor = boss ? 0x7030dc : 0x432189
  add(armor, 0, 0, 0, 0.87, 0.79, 0.69)
  add(ink, 0, 0.04, 0.37, 0.82, 0.54, 0.49)
  add(0xff6a19, 0, -0.61, 0.14, 0.53, 0.18, 0.47)
  for (const s of [-1, 1]) {
    add(0xff2154, s * 0.3, 0.07, 0.849, 0.21, 0.118, 0.062, undefined, s * 0.38)
    add(0xffef8c, s * 0.28, 0.06, 0.908, 0.105, 0.06, 0.024, undefined, s * 0.38)
    add(ink, s * 0.94, 0.05, 0, 0.27, 0.31, 0.34)
    add(armor, s * 1.21, 0.08, 0, 0.28, 0.5, 0.39)
    add(0xffaf12, s * 1.21, 0.1, 0, 0.3, 0.12, 0.41)
    add(0xff5240, s * 0.59, 0.74, 0, 0.18, 0.54, 0.17, cone, -s * 0.42)
    if (boss) {
      add(ink, s * 0.8, -0.89, 0, 0.5, 1.08, 0.55, cube, s * 0.3)
      add(armor, s * 1.1, -1.37, 0.13, 0.52, 0.46, 0.51)
      for (let j = 0; j < 3; j++)
        add(0xff9d00, s * (0.74 + j * 0.29), -1.76, 0.19, 0.15, 0.47, 0.15, cone, Math.PI)
    }
  }
  finish()
  return body
}

function worlds(parent: T.Scene) {
  const space = new T.Group(),
    sea = new T.Group(),
    lava = new T.Group()
  parent.add(space, sea, lava)
  const planet = cluster(space),
    globe = new T.SphereGeometry(1, 64, 40)
  planet.add(0xff7953, 16, 7, -31, 7, 7, 7, globe)
  planet.add(0xffb457, 16, 7, -31, 1, 1, 1, new T.TorusGeometry(10, 0.42, 8, 80).rotateX(1.32), 0.4)
  planet.add(0x8463ff, -12, -6, -21, 4, 4, 4, globe)
  planet.finish()
  const shelves = Array.from({ length: 5 }, (_, n) => {
    const shelf = new T.Group()
    sea.add(shelf)
    const reef = cluster(shelf)
    for (let i = 0; i < 12; i++) {
      const k = n * 12 + i
      const x = (i % 2 ? 1 : -1) * (5.8 + Math.sin(k * 2.13) * 2.5)
      const z = -i + Math.sin(k * 4.7)
      const y = -5.7 + Math.sin(k * 0.87) * 1.2
      reef.add(k % 2 ? 0x186897 : 0x1d89ab, x, y, z, 2.6, 1.8, 2.4)
      for (let j = -2; j <= 2; j++) {
        const h = 0.66 + 0.28 * Math.sin(j * 7 + k)
        reef.add(
          k % 3 === 0 ? 0xff765f : k % 3 === 1 ? 0xffbd38 : 0x37efca,
          x + j * 0.29,
          y + 1.8,
          z,
          0.13,
          h,
          0.16,
          undefined,
          -j * 0.42,
        )
      }
      for (let j = 0; j < 3; j++)
        reef.add(
          0x1dbd96,
          x - 0.84 + j * 0.23,
          y + 1.4,
          z + 0.54,
          0.11,
          0.85 + 0.48 * Math.sin(j + k),
          0.09,
          undefined,
          0.24 * j,
        )
    }
    reef.finish()
    return shelf
  })
  const schools = Array.from({ length: 3 }, (_, n) => {
    const school = new T.Group()
    sea.add(school)
    const fish = cluster(school)
    for (let i = 0; i < 9; i++) {
      const x = -i * 0.84,
        y = Math.sin(i * 8 + n) * 0.88,
        z = Math.cos(i) * 1.3
      fish.add(n === 1 ? 0x54f5e7 : 0xffb226, x, y, z, 0.43, 0.205, 0.16)
      fish.add(0xff6043, x - 0.42, y, z, 0.22, 0.36, 0.12, fish.cone, -Math.PI / 2)
      fish.add(0xfff9bb, x - 0.08, y, z, 0.07, 0.215, 0.17)
      fish.add(0x132749, x + 0.25, y + 0.04, z + 0.125, 0.042, 0.042, 0.042)
    }
    fish.finish()
    return school
  })
  const hill = cluster(lava)
  hill.add(0x654065, -14, -4, -29, 9, 17, 9, new T.CylinderGeometry(0.21, 1, 1, 12))
  hill.add(0xff5024, -14, 4, -29, 2.47, 1, 2.47)
  for (let i = 0; i < 12; i++)
    hill.add(0xffbd32, -14 + Math.sin(i * 7) * 2, 5 + Math.sin(i) * 2, -29, 0.18, 0.45, 0.18)
  hill.finish()
  const dots = new Float32Array(900 * 3)
  for (let i = 0; i < dots.length; i++) dots[i] = (Math.random() - 0.5) * (i % 3 === 0 ? 72 : 42)
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.BufferAttribute(dots.slice(), 3))
  const stars = new T.Points(
    geo,
    new T.PointsMaterial({ color: 0xbffaff, size: 0.085, transparent: true, opacity: 0.9 }),
  )
  parent.add(stars)
  return (level: number, t: number, travel: number) => {
    space.visible = level === 4
    sea.visible = level === 2
    lava.visible = level === 1
    stars.visible = space.visible || sea.visible || level === 3
    stars.position.z = -12
    stars.rotation.z = t * 0.025

    if (!stars.visible) return
    const position = geo.getAttribute('position')
    for (let i = 0; i < position.count; i++) {
      const j = i * 3
      position.setZ(i, 8 - T.MathUtils.euclideanModulo(8 - dots[j + 2]! - travel, 42))
      position.setY(
        i,
        21 - T.MathUtils.euclideanModulo(21 - dots[j + 1]! - (sea.visible ? t : 0), 42),
      )
    }
    position.needsUpdate = true
    if (!sea.visible) return
    shelves.forEach(
      (s, i) => (s.position.z = 24 - T.MathUtils.euclideanModulo(12 + i * 12 - travel, 60)),
    )
    schools.forEach((school, i) => {
      const side = i === 1 ? -1 : 1
      school.position.set(
        side * (((t * (1.3 + i * 0.4) + i * 19 + 9) % 45) - 19),
        2.3 - i * 1.9 + 0.5 * Math.sin(t + i),
        -18 + i * 6,
      )
      school.scale.x = side
      school.rotation.z = 0.11 * Math.cos(t * 2 + i)
    })
  }
}

export function arena(scene: T.Scene, backdrop: T.Scene, planes: T.Group[]) {
  const group = new T.Group()
  scene.add(group)
  const world = worlds(backdrop)
  const bots = Array.from({ length: 5 }, (_, i) => drone(i === 4))
  group.add(...bots)
  const arms = planes.map((root, i) => {
    const frame = new T.Group()
    root.add(frame)
    const { add, finish, cube } = cluster(frame)
    for (const s of [-1, 1]) {
      add(0x384574, s * 0.96, -0.46, 0, 0.28, 0.68, 0.3, cube, s * 0.24)
      add(i ? 0xff4095 : 0xed2326, s * 1.08, -0.75, 0.2, 0.31, 0.32, 0.6)
      add(0xffec7b, s * 1.08, -0.75, 0.78, 0.21, 0.21, 0.16)
    }
    finish()
    return frame
  })
  const geom = new T.OctahedronGeometry(1)
  const fx = new T.InstancedMesh(geom, new T.MeshBasicMaterial(), 640)
  fx.frustumCulled = false
  group.add(fx)
  const obj = new T.Object3D(),
    color = new T.Color()
  return (game: Battle | undefined, width: number, players: Point[], travel: number) => {
    group.visible = !!game
    world(game?.level ?? -1, game?.time ?? 0, travel)
    arms.forEach((a) => (a.visible = false))
    if (!game) return
    fx.count = 0
    const unit = Math.min(viewHeight, width * 0.88)
    function glow(x: number, y: number, r: number, hex: number, angle = 0, stretch = 1) {
      obj.position.set(x * width * 0.5, -y * viewHeight * 0.5, 0.35)
      obj.rotation.z = angle
      obj.scale.set(r * unit, r * unit * stretch, r * unit)
      obj.updateMatrix()
      fx.setMatrixAt(fx.count, obj.matrix)
      fx.setColorAt(fx.count++, color.setHex(hex))
    }
    bots.forEach((b, i) => {
      const e = game.enemies[i === 4 ? 0 : i]
      b.visible = !!e && e.boss === (i === 4)
      if (!e || !b.visible) return
      b.position.set(e.x * width * 0.7, -e.y * viewHeight * 0.7, -4)
      b.scale.setScalar(
        unit * 1.4 * game.arrival * (e.boss ? 0.093 : 0.054) * (e.flash > 0 ? 1.13 : 1),
      )
      b.rotation.z = Math.sin(game.time * 3 + i) * 0.14
      b.rotation.y = -e.x * 0.45
    })
    game.crew.forEach((f, i) => {
      const a = arms[f.id]!,
        p = location(players[i]!, i, players.length === 2)
      a.visible = f.gun > 0.04
      a.scale.set(1, f.gun, f.gun)
      if (f.boost > 0 || f.surge > 0 || f.shield > 0)
        for (let k = 0; k < 32; k++) {
          const angle = (k * Math.PI) / 16 + game.time * 4
          glow(
            p.x + ((0.145 * unit) / width) * Math.cos(angle) * 2,
            p.y + 0.24 * Math.sin(angle),
            0.007,
            f.surge > 0 ? 0xffb200 : 0x54fcff,
          )
        }
    })

    if (game.crew.some((f) => f.boost > 0)) {
      for (let i = 0; i < 44; i++) {
        const a = 2.4 * i,
          r = 0.6 + ((game.time * 3 + i * 0.39) % 1) * 0.88
        glow(
          r * Math.sin(a),
          r * Math.cos(a),
          0.002,
          0xd3fdff,
          Math.atan2(Math.sin(a) * width, Math.cos(a) * viewHeight),
          28,
        )
      }
    }
    game.danger.forEach((d) => {
      const u = d.age / d.duration
      for (let i = 0; i < 12; i++) {
        const v = Math.max(0, u - i * 0.013)
        const x = d.from.x + (d.x - d.from.x) * v
        const y = d.from.y + (d.y - d.from.y) * v - 0.2 * Math.sin(Math.PI * v)
        glow(x, y, 0.021 * (1 - i / 12), i ? 0xff1642 : 0xffeb8c, game.time * 9, 1.2)
      }
    })
    game.shots.forEach((s) => {
      const a = Math.atan2((s.target.x - s.from.x) * width, (s.from.y - s.target.y) * viewHeight)
      for (let i = 0; i < 5; i++)
        glow(
          s.x - (i * 0.018 * Math.sin(a) * unit) / width,
          s.y + (i * 0.018 * Math.cos(a) * unit) / viewHeight,
          (5 - i) * (s.power > 1 ? 0.007 : 0.0024),
          i ? (game.crew[s.owner]!.id ? 0xff42af : 0xffad02) : 0xffffff,
          a,
          2.3,
        )
    })
    game.sparks.forEach((s) => {
      for (let i = 0; i < 17; i++) {
        const angle = i * 2.4,
          r = Math.sqrt(s.age) * s.size * (0.21 + (i % 4) * 0.05)
        glow(
          s.x + (r * Math.cos(angle) * unit) / width,
          s.y + (r * Math.sin(angle) * unit) / viewHeight,
          0.019 * (1 - s.age / 0.48) * s.size,
          i % 2 ? 0xff8021 : 0xfff999,
          -angle,
          1.8,
        )
      }
    })
    fx.instanceMatrix.needsUpdate = true
    if (fx.instanceColor) fx.instanceColor.needsUpdate = true
  }
}
