import { orbit } from './orbit'
import { boulder, profile } from './landscape'
import * as T from 'three'
import { cluster } from './coast'
import { location, type Battle } from './combat'
import { viewHeight, type Point } from './flight'

function drone(boss: boolean) {
  const body = new T.Group()
  const { add, pack, cone, cube } = cluster(body)
  const rim = new T.TorusGeometry(1, 0.16, 6, 20)
  const nozzle = new T.CylinderGeometry(0.78, 1, 1, 16).rotateX(Math.PI / 2)
  const shell = new T.SphereGeometry(1, 24, 14)
  const detail = new T.SphereGeometry(1, 10, 6)
  const ink = 0x211343,
    armor = boss ? 0x932ddd : 0x5335bd
  add(armor, 0, 0, 0, 0.87, 0.79, 0.69, shell)
  add(0xbaa7ff, 0, 0.05, 0.42, 0.85, 0.595, 0.39, shell)
  add(ink, 0, 0.04, 0.37, 0.82, 0.54, 0.49, shell)
  add(0x9182d7, -0.23, 0.397, 0.716, 0.28, 0.047, 0.042, detail, 0.19)
  add(0xff6a19, 0, -0.61, 0.14, 0.53, 0.18, 0.47)
  for (const s of [-1, 1]) {
    add(0xff2154, s * 0.3, 0.07, 0.849, 0.21, 0.118, 0.062, undefined, s * 0.38)
    add(0xffef8c, s * 0.28, 0.06, 0.908, 0.105, 0.06, 0.024, undefined, s * 0.38)
    add(ink, s * 0.94, 0.05, 0, 0.27, 0.31, 0.34)
    add(armor, s * 1.21, 0.08, 0, 0.28, 0.5, 0.39)
    add(0xffaf12, s * 1.21, 0.1, 0, 0.3, 0.12, 0.41)
    // 进气口、导流叶片和发光轮毂共用机身的绘制批次。
    const x = s * 1.21
    add(0x8d70f2, x, 0.1, 0.32, 0.34, 0.34, 0.35, nozzle)
    add(ink, x, 0.1, 0.498, 0.265, 0.265, 0.025, nozzle)
    add(0xffc348, x, 0.1, 0.51, 0.268, 0.268, 0.28, rim)
    for (let j = 0; j < 6; j++) {
      const a = (j * Math.PI) / 3
      add(
        0x977ed4,
        x + 0.145 * Math.cos(a),
        0.1 + 0.145 * Math.sin(a),
        0.52,
        0.17,
        0.045,
        0.03,
        cube,
        a + s * 0.42,
      )
    }
    add(0x62faff, x, 0.1, 0.54, 0.099, 0.099, 0.058, detail)
    add(0xffca44, s * 0.51, 0.56, 0.24, 0.205, 0.095, 0.18, detail, -s * 0.57)
    add(0xff5240, s * 0.59, 0.74, 0, 0.18, 0.54, 0.17, cone, -s * 0.42)
    if (boss) {
      add(0xffb326, s * 0.32, 0.78, 0.17, 0.19, 0.62, 0.23, cone, -s * 0.32)
      add(0x302165, s * 0.9, -0.69, 0.24, 0.385, 0.385, 0.32, nozzle)
      add(0xf66825, s * 0.9, -0.69, 0.43, 0.236, 0.236, 0.24, rim)
      add(0xffef93, s * 0.9, -0.69, 0.46, 0.146, 0.146, 0.088, detail)
      add(ink, s * 0.8, -0.89, 0, 0.5, 1.08, 0.55, cube, s * 0.3)
      add(armor, s * 1.1, -1.37, 0.13, 0.52, 0.46, 0.51)
      for (let j = 0; j < 3; j++)
        add(0xff9d00, s * (0.74 + j * 0.29), -1.76, 0.19, 0.15, 0.47, 0.15, cone, Math.PI)
    }
  }
  return pack()
}

function worlds(parent: T.Scene) {
  const space = new T.Group(),
    sea = new T.Group(),
    lava = new T.Group()
  parent.add(space, sea, lava)
  let animateOrbit: ReturnType<typeof orbit> | undefined
  const stone = boulder()
  const coral = profile(
    [
      [-1, 0, 0x712766],
      [-0.88, 0.82, 0x99576f],
      [0.5, 0.72, 0xff9674],
      [0.85, 1, 0xffd99b],
      [1, 0.94, 0xffffbe],
      [0.99, 0.61, 0xffb169],
      [0.72, 0.56, 0x832258],
      [0.6, 0, 0x471c55],
    ],
    8,
    0.05,
  )
  const kelp = profile(
    [
      [-1, 0, 0x214162],
      [-0.32, 0.54, 0x47977f],
      [0.36, 1, 0x8ff591],
      [1, 0, 0xf5fd94],
    ],
    6,
    0.19,
  )

  const sand = new T.Mesh(
    new T.PlaneGeometry(105, 90),
    new T.ShaderMaterial({
      uniforms: { travel: { value: 0 } },
      vertexShader: `varying vec3 p;
    void main(){p=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
      fragmentShader: `varying vec3 p;uniform float travel;
    void main(){
      vec2 uv=vec2(p.x,p.z-travel);
      float d=sin(uv.x*2.+sin(uv.y*2.1))+.6*cos(uv.y*2.7+sin(uv.x*3.));
      float light=smoothstep(1.04,1.58,d)+.32*smoothstep(1.04,1.58,-d);
      float edge=smoothstep(1.,5.,abs(p.x));
      vec3 sand=mix(vec3(.03,.41,.46),vec3(.009,.11,.24),edge)+light*vec3(.04,.16,.18);
      gl_FragColor=vec4(mix(sand,vec3(.0,.093,.33),smoothstep(0.,34.,-p.z)),1.);
      #include <colorspace_fragment>
    }`,
    }),
  )
  sand.rotation.x = -Math.PI / 2
  sand.position.set(0, -6.4, -35)
  sea.add(sand)
  const shelves = Array.from({ length: 5 }, (_, n) => {
    const shelf = new T.Group()
    sea.add(shelf)
    const reef = cluster(shelf, true)
    for (let i = 0; i < 12; i++) {
      const k = n * 12 + i
      const x = (i % 2 ? 1 : -1) * (5.8 + Math.sin(k * 2.13) * 2.5)
      const z = -i + Math.sin(k * 4.7)
      const y = -5.7 + Math.sin(k * 0.87) * 1.2
      reef.add(k % 2 ? 0x186897 : 0x1d89ab, x, y, z, 2.6, 1.8, 2.4, stone, 0, k)
      for (let j = -1; j <= 1; j++) {
        const h = 0.66 + 0.28 * Math.sin(j * 7 + k)
        reef.add(
          k % 3 === 0 ? 0xff765f : k % 3 === 1 ? 0xffbd38 : 0x37efca,
          x + j * 0.38,
          y + 1.8,
          z,
          0.28,
          h,
          0.28,
          coral,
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
          kelp,
          0.24 * j,
        )
    }
    reef.finish()
    return shelf
  })
  const schools = Array.from({ length: 3 }, (_, n) => {
    const school = new T.Group()
    sea.add(school)
    const fish = cluster(school, true)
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
  const smoke = new T.Group()
  lava.add(smoke)
  const hill = cluster(lava)
  const crater = profile(
    [
      [-0.5, 1, 0x1c4a60],
      [-0.26, 0.84, 0x3a8167],
      [-0.12, 0.62, 0x624050],
      [0.12, 0.41, 0x623849],
      [0.36, 0.23, 0x9e4240],
      [0.42, 0.22, 0xff5520],
      [0.44, 0.18, 0xffd932],
      [0.38, 0.14, 0xff6812],
      [0.36, 0, 0xffee59],
    ],
    32,
    0.135,
  )
  hill.add(0xffffff, -12, -3, -24, 11, 19, 10, crater)
  const plume = cluster(smoke, true)
  smoke.position.set(-12, 5.6, -25)
  for (let i = 0; i < 11; i++) {
    const q = i / 10
    plume.add(
      i < 3 ? 0xffb682 : 0x9f7792,
      q * q * 7 + Math.sin(4 * i) * q,
      q * 6,
      0,
      0.7 + q * 1.3,
      0.8 + q,
      0.75 + q,
    )
  }
  plume.finish()
  for (let i = 0; i < 4; i++) {
    const a = ((2 + i * 3) * Math.PI) / 16
    for (let k = 0; k < 5; k++) {
      const j = 2 + i * 3 + (k > 3 ? 1 : 0)
      const n = 32 * (6 - k) + j
      const pos = crater.getAttribute('position')
      const x = pos.getX(n) * 11,
        y = pos.getY(n) * 19,
        z = pos.getZ(n) * 10
      const m = n - 32 + (k === 3 ? 1 : 0)
      const dx = pos.getX(m) * 11 - x,
        dy = pos.getY(m) * 19 - y,
        dz = pos.getZ(m) * 10 - z
      hill.add(
        k < 2 ? 0xffbd25 : 0xff5120,
        -12 + x + dx / 2 + 0.12 * Math.cos(a),
        -3 + y + dy / 2,
        -24 + z + dz / 2 + 0.12 * Math.sin(a),
        0.125,
        Math.hypot(dx, dy, dz) * 1.19,
        0.125,
        hill.cylinder,
        -Math.atan2(Math.hypot(dx, dz), dy),
        -Math.atan2(dz, dx),
      )
    }
  }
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
    if (space.visible) {
      animateOrbit ??= orbit(space)
      animateOrbit(t)
    }
    sea.visible = level === 2
    lava.visible = level === 1
    if (lava.visible) smoke.rotation.z = 0.095 * Math.sin(t * 1.2)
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
    sand.material.uniforms.travel!.value = travel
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
  const scout = drone(false)
  const bots = Array.from(
    { length: 5 },
    (_, i) =>
      new T.Mesh(
        i === 4 ? drone(true) : scout,
        new T.MeshStandardMaterial({
          vertexColors: true,
          roughness: 0.34,
          metalness: 0.2,
          emissive: 0xff581c,
        }),
      ),
  )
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
      b.material.emissiveIntensity =
        e.flash > 0
          ? e.flash * 10
          : e.boss && e.hp <= e.max / 2
            ? 0.18 + 0.12 * Math.sin(game.time * 9)
            : 0
      b.rotation.x = 0.09 * Math.sin(game.time * 2.6 + i)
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
