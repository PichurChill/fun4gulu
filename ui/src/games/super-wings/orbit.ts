import * as T from 'three'

// 云带和风暴按纬度绘制成可无缝循环的贴图，运行时只旋转球体。
function belts() {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 256
  const ctx = canvas.getContext('2d')!
  const palette = [0x7d3261, 0xaa4566, 0xeb745b, 0xfa9960, 0xffd690, 0xffb06c, 0xf6915d, 0xe26052]
  const tones = palette.map((hex) => new T.Color(hex))
  const tone = new T.Color()
  const pixels = ctx.createImageData(canvas.width, canvas.height)
  for (let x = 0; x < 512; x++) {
    const a = (x * Math.PI) / 256
    for (let y = 0; y < 256; y++) {
      const v =
        y +
        2.1 * Math.sin(a * 3 + y * 0.07) +
        0.72 * Math.cos(a * 9 - y * 0.25) +
        0.36 * Math.sin(a * 18 + y * 0.4)
      const f =
        0.48 +
        0.22 * Math.sin(v * 0.18) +
        0.13 * Math.cos(v * 0.49) +
        0.08 * Math.sin(v * 1.37) +
        0.06 * Math.cos(v * 0.087)
      const band = T.MathUtils.clamp(f * 7, 0, 6.999)
      const rgb = tone
          .lerpColors(tones[Math.floor(band)]!, tones[Math.ceil(band)]!, band % 1)
          .getHex(),
        offset = (y * 512 + x) * 4
      pixels.data[offset] = rgb >> 16
      pixels.data[offset + 1] = (rgb >> 8) & 255
      pixels.data[offset + 2] = rgb & 255
      pixels.data[offset + 3] = 255
    }
  }
  ctx.putImageData(pixels, 0, 0)
  for (const [x, y, r] of [
    [120, 157, 22],
    [196, 91, 9],
    [419, 135, 12],
  ] as const) {
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = ['#ffe1a6', '#ed855b', '#bf465c', '#ffaf6d'][i]!
      ctx.beginPath()
      ctx.ellipse(x, y, r * (1 - i * 0.23), r * (1 - i * 0.23) * 0.56, -0.1, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.wrapS = T.RepeatWrapping
  return map
}
export function orbit(space: T.Group) {
  const system = new T.Group()
  system.position.set(17.4, 9.4, -32)

  system.rotation.z = 0.32
  space.add(system)
  const planet = new T.Mesh(
    new T.SphereGeometry(7, 48, 32),
    new T.MeshStandardMaterial({ map: belts(), roughness: 0.92 }),
  )
  system.add(planet)
  const ring = new T.RingGeometry(8.4, 12, 96, 32)
  const colors: number[] = []
  const c = new T.Color()
  for (let i = 0; i < ring.attributes.position!.count; i++) {
    const j = Math.floor(i / 97)
    c.setHex(j < 5 ? 0xf8ae6f : j < 21 ? 0xffdfae : j < 24 ? 0x653971 : 0xf09773)
    c.multiplyScalar(0.67 + 0.15 * Math.sin(j * 0.56))
    colors.push(c.r, c.g, c.b)
  }
  ring.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  const disk = new T.Mesh(ring, new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide }))
  disk.rotation.x = -1.32
  system.add(disk)
  const rocks = new T.InstancedMesh(
    new T.IcosahedronGeometry(1, 0),
    new T.MeshLambertMaterial(),
    98,
  )
  const dummy = new T.Object3D()
  for (let i = 0; i < 98; i++) {
    const a = i * 2.4,
      r = 12.5 + 0.8 * Math.cos(i * 7)
    dummy.position.set(r * Math.cos(a), r * Math.sin(a), 0.31 * Math.sin(i))
    dummy.rotation.set(a, i, i * 0.4)
    dummy.scale.setScalar(0.047 + 0.105 * (1 + Math.sin(i * 4)))
    dummy.updateMatrix()
    rocks.setMatrixAt(i, dummy.matrix)
    rocks.setColorAt(i, c.setHex(i % 3 ? 0xcb8694 : 0xffd992))
  }
  disk.add(rocks)
  const moon = new T.Mesh(
    new T.SphereGeometry(3.65, 32, 20),
    new T.MeshStandardMaterial({ color: 0x725aca, roughness: 1 }),
  )
  moon.position.set(-12, -6, -23)
  space.add(moon)
  const craters = new T.InstancedMesh(
    new T.TorusGeometry(1, 0.2, 5, 18),
    new T.MeshLambertMaterial(),
    24,
  )
  const center = new T.Vector3()
  for (let i = 0; i < 24; i++) {
    dummy.position.setFromSphericalCoords(3.61, Math.acos(1 - (i + 0.5) / 12), i * 2.4)
    dummy.lookAt(center)
    dummy.scale.setScalar(0.18 + 0.37 * (1 + Math.sin(i * 31)) * 0.5)
    dummy.updateMatrix()
    craters.setMatrixAt(i, dummy.matrix)
    craters.setColorAt(i, c.setHex(0x6650b2))
  }
  moon.add(craters)
  return (t: number, aspect: number) => {
    const fit = Math.min(1, aspect * 0.71)
    system.position.x = 17.4 * fit
    system.scale.setScalar(0.5 + 0.32 * fit)
    moon.position.x = -12 * fit
    moon.scale.setScalar(0.44 + 0.56 * fit)
    planet.rotation.y = t * 0.043
    rocks.rotation.z = t * 0.058
    moon.rotation.y = t * 0.067
  }
}
