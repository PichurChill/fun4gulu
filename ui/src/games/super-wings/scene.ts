import { skyDome, weatherMap } from './atmosphere'
import { skyway } from './skyway'
import { batchHull } from './batch'
import { arena } from './arena'
import { location, type Battle } from './combat'
import * as T from 'three'
import { expressWorld, freight, thunder, mailbox } from './express'
import { aircraft } from './aircraft'
import { coast } from './coast'
import {
  viewHeight,
  flightSpace,
  destination,
  objective,
  route,
  type Objective,
  gatePosition,
  gateProjection,
  cameraZ,
  inside,
  course,
  offset,
  type Point,
} from './flight'
function gate() {
  const group = new T.Group()
  const gold = new T.MeshStandardMaterial({
    color: 0xffac00,
    emissive: 0xff7700,
    emissiveIntensity: 0.42,
  })
  group.add(new T.Mesh(new T.TorusGeometry(1, 0.086, 14, 80), gold))
  const shine = new T.MeshBasicMaterial({ color: 0xfffaba })
  group.add(new T.Mesh(new T.TorusGeometry(1, 0.024, 8, 80), shine).translateZ(0.083))
  const star = new T.Shape()
  for (let i = 0; i < 10; i++) {
    const angle = (i * Math.PI) / 5,
      r = i % 2 ? 0.205 : 0.395
    star[i ? 'lineTo' : 'moveTo'](Math.sin(angle) * r, Math.cos(angle) * r)
  }
  star.closePath()
  group.add(
    new T.Mesh(
      new T.ExtrudeGeometry(star, {
        depth: 0.08,
        bevelSize: 0.043,
        bevelThickness: 0.05,
        bevelSegments: 4,
      }),
      gold,
    ),
  )
  const icons = { star: group.children[2]!, storm: thunder(), parcel: freight(), drop: mailbox() }
  group.add(icons.storm, icons.parcel, icons.drop)
  const markers = new T.InstancedMesh(new T.OctahedronGeometry(0.087), shine, 12)
  const mark = new T.Object3D()
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6
    mark.rotation.z = a
    mark.position.set(Math.cos(a), Math.sin(a), 0.086)
    mark.scale.set(1.65, 0.74, 0.8)
    mark.updateMatrix()
    markers.setMatrixAt(i, mark.matrix)
  }
  group.add(markers)
  const track = new T.Mesh(
    new T.TorusGeometry(1.15, 0.026, 8, 88),
    new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8 }),
  )

  // 外圈独立于景深，锁定目标后仍能从机身四周看到对准状态。

  const arrow = new T.Mesh(
    new T.ConeGeometry(0.115, 0.265, 4),
    new T.MeshBasicMaterial({ color: 0xffec78 }),
  )
  const guide = new T.Group()
  const blue = new T.MeshBasicMaterial({ color: 0xeaffff, transparent: true, opacity: 0.85 })
  const arc = new T.TorusGeometry(1, 0.055, 6, 12, Math.PI * 0.32)
  for (let i = 0; i < 4; i++) {
    const segment = new T.Mesh(arc, blue)
    segment.rotation.z = (i * Math.PI) / 2
    guide.add(segment)
  }
  const burst = new T.Group()
  const sparks = new T.InstancedMesh(new T.OctahedronGeometry(1), new T.MeshBasicMaterial(), 26)
  const wave = new T.Mesh(
    new T.TorusGeometry(1, 0.033, 8, 64),
    new T.MeshBasicMaterial({ transparent: true }),
  )
  burst.add(sparks, wave)
  const matrix = new T.Object3D()
  let age = 1
  function flash(x: number, y: number, points: number) {
    age = 0
    burst.position.set(x, y, 0)
    wave.material.color.setHex(points ? 0xfff892 : 0xffffff)
    sparks.visible = points > 0
    for (let j = 0; j < sparks.count; j++)
      sparks.setColorAt(j, new T.Color([0xffc20b, 0xffffff, 0x39f9eb, 0xff6a47][j % 4]!))
    if (sparks.instanceColor) sparks.instanceColor.needsUpdate = true
  }
  function animate(t: number, dt: number, radius: number, error: number, kind: Objective) {
    markers.rotation.z = t * 0.38
    const danger = kind === 'storm'
    const aligned = error <= inside
    const safe = danger ? !aligned : aligned
    const color = danger ? 0xff2946 : safe ? 0x22ffc9 : kind === 'drop' ? 0x228aff : 0xffac00
    gold.color.setHex(color)
    gold.emissive.setHex(
      danger ? 0xf91836 : safe ? 0x00c599 : kind === 'drop' ? 0x005bfc : 0xff7300,
    )
    track.visible = aligned
    track.scale.setScalar(radius * (0.93 + 0.025 * Math.sin(t * 9)))
    track.material.color.setHex(
      danger ? 0xff234c : kind === 'star' && error <= 0.36 ? 0xffff91 : 0x00ffad,
    )
    for (const icon of Object.values(icons)) icon.visible = icon === icons[kind]
    icons[kind].rotation.y = Math.sin(t * 3) * (kind === 'star' ? 0.75 : 0.32)
    icons.storm.position.y = Math.sin(t * 8) * 0.065
    guide.rotation.z = t * 0.43
    age += dt * 1.45
    burst.visible = age < 1
    if (!burst.visible) return
    wave.material.opacity = 1 - age
    wave.scale.setScalar(radius * (1 + age * 1.15))
    for (let j = 0; j < sparks.count; j++) {
      const a = j * 2.4,
        r = radius * (0.48 + age * (0.82 + (j % 5) * 0.28))
      matrix.position.set(Math.cos(a) * r, Math.sin(a) * r + 0.5 * age - age * age, 0.5 + age)
      matrix.scale.setScalar(0.105 * (1 - age))
      matrix.scale.y *= 2.2
      matrix.rotation.z = a + age * 5
      matrix.updateMatrix()
      sparks.setMatrixAt(j, matrix.matrix)
    }
    sparks.instanceMatrix.needsUpdate = true
  }
  return { group, track, arrow, guide, burst, flash, animate }
}

// 以机翼两侧的世界坐标采样尾迹。两条带子分别随滚转和横移弯曲。
function wake(scene: T.Scene, color: number) {
  const n = 22
  const material = new T.MeshBasicMaterial({
    color,
    side: T.DoubleSide,
    transparent: true,
    opacity: 0.57,
    vertexColors: true,
    depthWrite: false,
  })
  const strips = [-1, 1].map((side) => {
    const geo = new T.BufferGeometry()
    const position = new T.BufferAttribute(new Float32Array(n * 6), 3)
    geo.setAttribute('position', position)
    const fade = new T.BufferAttribute(new Float32Array(n * 8), 4)
    for (let j = 0; j < n * 2; j++) fade.setXYZW(j, 1, 1, 1, 1 - Math.floor(j / 2) / (n - 1))
    geo.setAttribute('color', fade)
    const indices = []
    for (let j = 0; j < n - 1; j++) {
      const k = j * 2
      indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2)
    }
    geo.setIndex(indices)
    const mesh = new T.Mesh(geo, material)
    mesh.frustumCulled = false
    scene.add(mesh)
    return { mesh, side, position, points: Array.from({ length: n }, () => new T.Vector3()) }
  })
  let fresh = true
  return (plane: T.Group, active: boolean, dt: number, heli: boolean) => {
    for (const { mesh, side, position, points } of strips) {
      mesh.visible = active
      if (!active) continue
      const p = points[0]!.set(
        side * (heli ? 0.708 : 1.973),
        heli ? -1.19 : 0.765,
        heli ? -0.773 : -0.43,
      )
      plane.localToWorld(p)
      for (let j = 1; j < n; j++)
        points[j]!.lerp(points[j - 1]!, fresh ? 1 : 1 - Math.exp(-dt * 38))
      points.forEach((pt, j) => {
        const f = j / (n - 1),
          w = 0.049 * (1 - f)
        for (let k = 0; k < 2; k++)
          position.setXYZ(2 * j + k, pt.x + (k ? 1 : -1) * w, pt.y - f * 1.58, pt.z + f * 3.95)
      })
      position.needsUpdate = true
    }
    fresh = !active
  }
}

export function createScene(canvas: HTMLCanvasElement) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true })
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(40, 1, 0.1, 110)
  camera.position.z = cameraZ
  const sun = new T.DirectionalLight(0xfff0da, 2.15)
  sun.position.set(-5, 8, 5)
  const rim = new T.DirectionalLight(0xfffaff, 2.7)
  rim.position.set(3, 5, -6)
  scene.add(sun, rim, new T.HemisphereLight(0xfffdff, 0xc4e6ff, 1.84))
  const backdrop = new T.Scene()
  const fog = new T.FogExp2(0xc1f4ff, 0.023)
  backdrop.fog = fog
  backdrop.add(...scene.children.map((light) => light.clone()))
  const islands = new T.Group()
  backdrop.add(islands)
  const weather = weatherMap()
  const sky = skyDome(backdrop, weather)
  const scenery = coast(islands, weather)
  let highway: ReturnType<typeof skyway> | undefined
  let cities: ReturnType<typeof expressWorld> | undefined
  renderer.autoClear = false
  const planes = [aircraft('jett'), aircraft('dizzy')]
  for (const plane of planes) batchHull(plane.root)
  const gates = [gate(), gate()]
  const trails = [wake(scene, 0xffeb94), wake(scene, 0xffcaf7)]
  for (const g of gates) scene.add(g.group, g.guide, g.burst, g.track, g.arrow)
  scene.add(...planes.map((p) => p.root))
  function resize() {
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2, Math.sqrt(3200000 / (w * h))))
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  resize()
  const daylight = new T.Color(0xfff0da),
    sunset = new T.Color(0xff9855)
  const sunlight = backdrop.children.find((m) => m instanceof T.DirectionalLight)!
  const day = new T.Color(0xbfefff),
    evening = new T.Color(0xffcdab)
  let fight: ReturnType<typeof arena> | undefined
  function draw(
    t: number,
    dt: number,
    players: Point[],
    solo: number,
    index: number,
    progress: number,
    travel: number,
    active: boolean,
    finishing: boolean,
    express: boolean,
    game?: Battle,
  ) {
    const width = viewHeight * camera.aspect,
      dual = solo === -1,
      menu = !players.length
    const dusk = menu ? 0 : T.MathUtils.smoothstep(index + progress, 11, 14)
    fog.color.lerpColors(day, evening, dusk)
    sunlight.color.lerpColors(daylight, sunset, dusk)
    const reef = menu ? 0 : T.MathUtils.smoothstep(index + progress, 5, 7) * (1 - dusk)

    const zone = game?.level ?? (express && !menu && route(index) === 2 ? 3 : 0)
    sky(t, zone, zone === 1 ? 0.77 : express && !game && !menu && route(index) === 1 ? 1 : dusk)
    if (game)
      fight ??= arena(
        scene,
        backdrop,
        planes.map((p) => p.root),
        weather,
      )
    fight?.(game, width, players, travel)
    const deep = game?.level === 2 || game?.level === 4
    fog.density = game?.level === 4 ? 0.005 : deep ? 0.042 : 0.023
    if (deep) fog.color.setHex(game?.level === 4 ? 0x1a1549 : 0x00549c)
    islands.visible = !express && !deep
    const city = game?.level === 0
    if (highway) highway.group.visible = city
    if (city) {
      if (cities) cities.world.visible = false
      highway ??= skyway(backdrop)
      highway.draw(travel, camera.aspect, players, width)
      fog.color.setHex(0xb5daff)
      fog.density = 0.025
    } else if (express) {
      cities ??= expressWorld(backdrop, weather)
      cities.world.visible = true
      const stage = game?.level === 3 ? 2 : menu ? 0 : route(index)
      const local = game ? 6 : menu ? 0 : (index % 6) + progress
      cities.draw(travel, stage, local, camera.aspect, t)
      fog.color.setHex([0xb9edff, 0xffc785, 0x698acb][stage]!)
      sunlight.color.setHex([0xfff0da, 0xffce89, 0xb9ccff][stage]!)
    } else {
      if (cities) cities.world.visible = false
      if (zone === 1) {
        fog.color.setHex(0xf3a179)
        fog.density = 0.016
        sunlight.color.setHex(0xffbf85)
      }
      if (islands.visible) scenery(t, travel, dusk, camera.aspect, reef, zone === 1)
    }
    const kind = objective(index, express)
    for (const [i, { root, rotor, tail }] of planes.entries()) {
      const s = i ? 1 : -1
      rotor.rotation.y += dt * (menu ? 4 : 23)
      tail.rotation.x += dt * 15
      root.visible = menu || dual || solo === i
      const ring = gates[i]!
      ring.group.visible = !game && active && root.visible
      ring.guide.visible =
        !express && ring.group.visible && index + 1 < course.length && progress > 0.32
      if (!ring.group.visible) {
        ring.track.visible = false
        ring.arrow.visible = false
      }
      if (game || (!active && !finishing)) ring.burst.visible = false
      if (menu) {
        root.scale.setScalar(Math.min(width * 0.1, viewHeight * (i ? 0.153 : 0.166)))
        root.position.set(
          width * s * 0.225,
          (i ? 0.16 : 0.032) + 0.055 * Math.sin(2 * t + i * 2),
          0,
        )
        root.rotation.set(
          0.11,
          -s * (0.63 + 0.095 * Math.sin(t * 0.82 + i)),
          s * 0.12 + 0.048 * Math.sin(t + i),
          'XYZ',
        )
      } else if (game && root.visible) {
        const lane = dual ? i : 0,
          p = players[lane]!,
          f = game.crew[lane]!,
          pos = location(p, lane, dual)
        root.position.set((width * pos.x) / 2, (-viewHeight * pos.y) / 2, 0)
        root.scale.setScalar(
          Math.min(width * (dual ? 0.041 : 0.06), 0.44) * (f.boost > 0 ? 0.84 : 1),
        )
        root.rotation.set(-0.24 + p.y * 0.29, Math.PI - p.x * 0.27, p.x * 0.53, 'YXZ')
      } else if (root.visible) {
        const lane = dual ? i : 0
        const p = players[lane]!,
          goal = destination(index, lane, progress, express)
        const { radius } = flightSpace(camera.aspect, dual)
        const pos = gatePosition(p, camera.aspect, lane, dual)
        root.position.set(pos.x, pos.y, 0)
        root.scale.setScalar(Math.min(width * (dual ? 0.044 : 0.077), 0.36))
        root.rotation.set(-0.26 + p.y * 0.23, Math.PI - p.x * 0.2, p.x * 0.49, 'YXZ')
        const center = gatePosition(goal, camera.aspect, lane, dual)
        const q = gateProjection(center, progress)
        const error = offset(p, goal, camera.aspect, dual)
        ring.track.position.set(center.x, center.y, 0)
        ring.arrow.visible = active && kind !== 'storm' && error > inside
        if (ring.arrow.visible) {
          const a = Math.atan2(center.y - pos.y, center.x - pos.x)
          ring.arrow.rotation.z = a - Math.PI / 2
          ring.arrow.scale.setScalar(radius)
          ring.arrow.position.set(
            pos.x + Math.cos(a) * radius * 0.78,
            pos.y + Math.sin(a) * radius * 0.78,
            0,
          )
        }
        ring.group.position.set(q.x, q.y, q.z)
        ring.group.scale.setScalar(radius)
        if (ring.guide.visible) {
          const next = gateProjection(
            gatePosition(destination(index + 1, lane, 0, express), camera.aspect, lane, dual),
            0,
          )
          ring.guide.position.set(next.x, next.y, next.z)
          ring.guide.scale.setScalar(radius * T.MathUtils.smoothstep(progress, 0.32, 0.57))
        }
        if (active || finishing) ring.animate(t, dt, radius, error, kind)
        if (finishing) ring.track.visible = false
      }
      trails[i]!(root, active && root.visible, dt, i === 1)
    }
    renderer.clear()
    renderer.render(backdrop, camera)
    renderer.clearDepth()
    renderer.render(scene, camera)
  }
  function flash(player: Point, lane: number, solo: number, points: number) {
    const { x, y } = gatePosition(player, camera.aspect, lane, solo === -1)
    gates[solo === -1 ? lane : solo]!.flash(x, y, points)
  }
  function dispose() {
    observer.disconnect()
    for (const layer of [scene, backdrop])
      layer.traverse((m) => {
        if (m instanceof T.InstancedMesh) m.dispose()
        if (m instanceof T.Mesh || m instanceof T.Points) {
          m.geometry.dispose()
          m.material.map?.dispose()
          m.material.dispose()
        }
      })
    weather.dispose()
    renderer.dispose()
  }
  return { draw, dispose, flash, aspect: () => camera.aspect }
}
