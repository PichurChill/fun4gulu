import * as T from 'three'
import { aircraft } from './aircraft'
import { viewHeight, flightSpace, target, type Point } from './flight'

function landscape(scene: T.Scene) {
  let seed = 42
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const clouds = new T.Group()
  const ground = new T.Group()
  scene.add(clouds, ground)
  const sphere = new T.SphereGeometry(1, 24, 16)
  const cone = new T.ConeGeometry(1, 1, 9)
  const materials = new Map<number, T.MeshStandardMaterial>()
  function item(
    parent: T.Object3D,
    color: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    g: T.BufferGeometry = sphere,
  ) {
    if (!materials.has(color))
      materials.set(color, new T.MeshStandardMaterial({ color, roughness: 1 }))
    const mesh = new T.Mesh(g, materials.get(color))
    mesh.position.set(x, y, z)
    mesh.scale.set(w, h, d)
    parent.add(mesh)
    return mesh
  }
  for (let i = 0; i < 26; i++) {
    const x = random() * 80 - 40,
      y = random() * 12 - 1,
      z = -14 - random() * 23
    for (let j = -2; j <= 2; j++) {
      const r = 1.65 - Math.abs(j) * 0.51
      item(clouds, 0xffffff, x + j * 1.2, y + r * 0.31, z + random(), 1.64, r * 0.79, 1.3)
    }
  }
  item(scene, 0x42d8eb, 0, -5.7, -25, 80, 1, 60)
  for (let i = 0; i < 36; i++) {
    const x = random() * 85 - 42
    const h = 3 + random() * 8
    item(scene, 0x68c4d1, x, -6, -42 + random() * 12, 4, h, 5)
  }
  for (let i = 0; i < 18; i++) {
    const z = -i * 3.1
    for (const side of [-1, 1]) {
      const x = side * (8.6 + random() * 3 + Math.sin(i * 0.66) * 2)
      const h = 2 + random() * 3.7
      item(ground, 0xf8c572, x, -6.4, z, 6.1, h, 4)
      item(ground, i % 2 ? 0x87ce47 : 0xb3df44, x, -6.16, z, 5.86, h, 3.93)
      for (let k = 0; k < 5; k++) {
        const dx = (random() - 0.55) * 7,
          dy = -6.16 + h * Math.sqrt(1 - (dx / 5.86) ** 2)
        const scale = 0.5 + random()
        item(ground, 0x95522f, x + dx, dy, z, 0.076, 0.48, 0.076)
        item(
          ground,
          k % 2 ? 0x138e69 : 0x259f55,
          x + dx,
          dy + 0.57 * scale,
          z,
          0.42 * scale,
          1.35 * scale,
          0.42 * scale,
          cone,
        )
      }
    }
  }
  return { clouds, ground }
}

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
  return group
}
export function createScene(canvas: HTMLCanvasElement) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(40, 1, 0.1, 110)
  camera.position.z = 10
  scene.fog = new T.FogExp2(0xcbf6ff, 0.024)
  const sun = new T.DirectionalLight(0xfff1d8, 2.12)
  sun.position.set(-5, 8, 5)
  const rim = new T.DirectionalLight(0xfffaff, 2.3)
  rim.position.set(3, 5, -6)
  scene.add(sun, rim, new T.HemisphereLight(0xffffff, 0xc2dafa, 1.88))
  const backdrop = new T.Scene()
  backdrop.fog = scene.fog
  backdrop.add(...scene.children.map((light) => light.clone()))
  const { clouds, ground } = landscape(backdrop)
  renderer.autoClear = false
  const planes = [aircraft('jett'), aircraft('dizzy')]
  const gates = [gate(), gate()]
  scene.add(...planes.map((p) => p.root), ...gates)
  const height = viewHeight
  function resize() {
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  resize()
  function draw(
    t: number,
    players: Point[],
    solo: number,
    index: number,
    progress: number,
    elapsed: number,
  ) {
    const width = height * camera.aspect,
      dual = solo === -1
    const menu = !players.length
    ground.position.z = (elapsed * 4) % (18 * 3.1)
    for (const obj of ground.children) {
      if (obj.position.z + ground.position.z > 8) obj.position.z -= 18 * 3.1
      if (obj.position.z + ground.position.z < 8 - 18 * 3.1) obj.position.z += 18 * 3.1
    }
    clouds.position.x = Math.sin(t * 0.05) * 3
    for (const [i, { root, rotor, tail }] of planes.entries()) {
      const s = i ? 1 : -1
      rotor.rotation.y = t * (menu ? 4 : 23)
      tail.rotation.x = t * 15
      root.visible = menu || dual || solo === i
      const ring = gates[i]!
      ring.visible = !menu && root.visible
      if (menu) {
        root.scale.setScalar(Math.min(width * 0.098, height * 0.179))
        root.position.set(width * s * 0.225, height * 0.002 + 0.084 * Math.sin(2 * t + i * 2), 0)
        root.rotation.set(0.135, -s * 0.61, s * 0.12 + 0.055 * Math.sin(t + i))
      } else if (root.visible) {
        const lane = dual ? i : 0
        const p = players[lane]!,
          goal = target(index, lane)
        const center = dual ? s * 0.244 * width : 0
        const { dx, dy, radius } = flightSpace(camera.aspect, dual)
        root.position.set(center + p.x * dx, -0.68 - p.y * dy, 0)
        root.scale.setScalar(Math.min(width * (dual ? 0.044 : 0.077), 0.36))
        root.rotation.set(-0.24 + p.y * 0.21, Math.PI + p.x * 0.18, p.x * 0.46, 'YXZ')
        const z = -25 * (1 - progress)
        ring.position.set(center * (1 - z / 10) + goal.x * dx, -0.68 - goal.y * dy, z)
        ring.scale.setScalar(radius)
        ring.rotation.z = 0.12 * Math.sin(t * 2)
      }
    }
    renderer.clear()
    renderer.render(backdrop, camera)
    renderer.clearDepth()
    renderer.render(scene, camera)
  }
  function dispose() {
    observer.disconnect()
    for (const layer of [scene, backdrop])
      layer.traverse((m) => {
        if (m instanceof T.Mesh) {
          m.geometry.dispose()
          m.material.map?.dispose()
          m.material.dispose()
        }
      })
    renderer.dispose()
  }
  return { draw, dispose, aspect: () => camera.aspect }
}
