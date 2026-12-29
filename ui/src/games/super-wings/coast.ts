import { boulder, canopy, frond, packScenery, type Placements } from './landscape'
import * as T from 'three'

// 相同形状的植被、岩石与建筑共用绘制批次，整座岛一起循环。
export function cluster(parent: T.Object3D, scenic = false) {
  const batches: Placements = new Map()
  const sphere = new T.SphereGeometry(1, scenic ? 12 : 18, scenic ? 8 : 12)
  const cone = new T.ConeGeometry(1, 1, 16)
  const cylinder = new T.CylinderGeometry(1, 1, 1, 16)
  const cube = new T.BoxGeometry()
  const material = scenic
    ? new T.MeshLambertMaterial()
    : new T.MeshStandardMaterial({ roughness: 0.92 })
  const painted = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide })
  function add(
    color: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    geo: T.BufferGeometry = sphere,
    roll = 0,
    yaw = 0,
  ) {
    const m = new T.Object3D()
    m.position.set(x, y, z)
    m.scale.set(w, h, d)
    m.rotation.set(0, yaw, roll, 'YXZ')
    m.updateMatrix()
    if (!batches.has(geo)) batches.set(geo, [])
    batches.get(geo)!.push({ matrix: m.matrix, color: new T.Color(color) })
  }
  function finish() {
    if (scenic) {
      const compact: Placements = new Map()
      for (const [g, list] of batches)
        if (g.index && list.length * g.getAttribute('position').count <= 2400) compact.set(g, list)
      if (compact.size > 1) {
        parent.add(new T.Mesh(packScenery(compact), painted))
        for (const g of compact.keys()) batches.delete(g)
      }
    }
    batches.forEach((entries, geometry) => {
      const mesh = new T.InstancedMesh(
        geometry,
        geometry.hasAttribute('color') ? painted : material,
        entries.length,
      )
      entries.forEach(({ matrix, color }, j) => {
        mesh.setMatrixAt(j, matrix)
        mesh.setColorAt(j, color)
      })
      parent.add(mesh)
    })
  }
  return { add, finish, cone, cylinder, cube, pack: () => packScenery(batches) }
}

function balloon(color: number) {
  const group = new T.Group()
  const shape = [
    [0.16, -0.93],
    [0.25, -0.72],
    [0.62, -0.34],
    [0.79, 0.03],
    [0.78, 0.36],
    [0.65, 0.63],
    [0.37, 0.83],
    [0, 0.9],
  ]
  const curve = new T.SplineCurve(shape.map(([x, y]) => new T.Vector2(x!, y!)))
  const section = new T.LatheGeometry(curve.getPoints(20), 4, 0, Math.PI / 6)
  const { add, finish, cylinder } = cluster(group, true)
  for (let i = 0; i < 12; i++)
    add(i % 2 ? 0xfff4d3 : color, 0, 0, 0, 1, 1, 1, section, 0, (i * Math.PI) / 6)
  add(0xae5b2c, 0, -1.26, 0, 0.17, 0.22, 0.17, cylinder)
  add(0xffc442, 0, -1.17, 0, 0.19, 0.052, 0.19, cylinder)
  for (const s of [-1, 1]) add(0x643841, 0.12 * s, -1.04, 0, 0.016, 0.28, 0.016, cylinder)
  finish()
  return group
}

function sailboat(side: number) {
  const boat = new T.Group()
  const { add, cylinder, finish } = cluster(boat)
  add(0x12568c, 0, 0.06, 0, 1.05, 0.31, 0.54)
  add(0xfff3bf, 0, 0.2, 0, 1.04, 0.24, 0.5)
  add(0x75351b, 0, 1.45, 0, 0.039, 2.3, 0.039, cylinder)
  for (const s of [-1, 1]) {
    const shape = new T.Shape()
    shape.moveTo(s * 0.065, 0.55)
    shape.lineTo(s * 0.065, s < 0 ? 2.55 : 2.18)
    shape.quadraticCurveTo(s * 0.77, 1.5, s * 0.91, 0.55)
    shape.closePath()
    boat.add(
      new T.Mesh(
        new T.ShapeGeometry(shape),
        new T.MeshStandardMaterial({ color: s === side ? 0xff593e : 0xfffee7, side: T.DoubleSide }),
      ),
    )
  }
  add(0xffb800, 0.2, 2.5, 0, 0.22, 0.096, 0.035)
  finish()
  return boat
}

export function coast(scene: T.Group) {
  let seed = 937
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const cloud = new T.Group()
  scene.add(cloud)
  const sky = cluster(cloud, true)
  for (let i = 0; i < 23; i++) {
    const x = rand() * 84 - 42,
      y = rand() * 10 + 0.8,
      z = -23 - rand() * 17
    const r = 0.55 + rand() * 0.8
    for (let j = -3; j <= 3; j++) {
      const h = (2.1 - Math.abs(j) * 0.48 + 0.42 * Math.sin(i * 7 + j * 4)) * r
      sky.add(
        0xffffff,
        x + j * r * 1.12,
        y + h * 0.38,
        z + rand() * 0.6,
        (1.6 + 0.25 * Math.cos(i + j)) * r,
        h,
        1.28 * r,
      )
    }
  }
  sky.finish()
  const peaks = cluster(scene, true)
  for (let i = 0; i < 36; i++) {
    const x = rand() * 105 - 52
    const h = 4 + rand() * 6
    peaks.add(i % 2 ? 0x339eb0 : 0x478ec5, x, -6, -44 - rand() * 24, 3 + rand() * 4, h, 6)
  }
  peaks.finish()
  const sea = new T.Mesh(
    new T.PlaneGeometry(190, 115),
    new T.ShaderMaterial({
      uniforms: {
        clock: { value: 0 },
        distanceRun: { value: 0 },
        sunset: { value: 0 },
        reef: { value: 0 },
      },
      vertexShader: `
 varying vec3 v;
 void main(){v=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(v,1.);}`,
      fragmentShader: `
 varying vec3 v;
 uniform float clock,distanceRun,sunset,reef;
 void main(){
 vec2 p=vec2(v.x,v.z-distanceRun);
 float f=sin(p.x*2.4+clock)+sin(p.y*12.+sin(p.x*1.7+clock)*1.6+clock)+sin(p.y*7.-clock*.8);
 float farMix=smoothstep(5.,52.,-v.z);
 vec3 water=mix(vec3(.006,.56,.73),vec3(.012,.28,.62),farMix);
 water+=.035*f;
 float shoal=sin(.73*p.x+sin(.4*p.y))+sin(.62*p.y+sin(.5*p.x))+.055*f;
 water=mix(water,vec3(.065,.89,.61),reef*smoothstep(.07,1.4,shoal));
 water=mix(water,vec3(1.,.43,.34),reef*.72*smoothstep(1.42,1.92,shoal));
 float crest=smoothstep(2.22,2.72,f);
 water=mix(water,vec3(.55,1.,1.),crest*.78);
 water=mix(water,vec3(.39,.87,1.),farMix*.84);
 float path=exp(-abs(v.x+5.)*.4);
 water=mix(water,vec3(.52,.24,.5),sunset*.56);
 water+=sunset*path*vec3(.93,.45,.17)*(.9+.28*f);
 gl_FragColor=vec4(water,1.);
 #include <colorspace_fragment>
 }`,
    }),
  )
  sea.rotation.x = -Math.PI / 2
  sea.position.set(0, -4.3, -43)
  scene.add(sea)
  const stone = boulder(),
    leaf = frond(),
    bush = canopy()
  const railing = new T.TorusGeometry(0.64, 0.025, 5, 24).rotateX(Math.PI / 2)
  const towerBand = new T.CylinderGeometry(1 - 0.054, 1 + 0.054, 1, 24)
  const islands: T.Group[] = []
  for (let i = 0; i < 12; i++) {
    const island = new T.Group()
    scene.add(island)
    islands.push(island)
    const s = i % 2 ? 1 : -1
    island.position.set(s * (8.7 + rand() * 3), -4.3, 0)
    const { add, finish, cylinder, cone, cube } = cluster(island, true)
    add(0xd3fffd, 0, -0.15, 0, 6.83, 0.37, 4.33)
    add(0xffd485, 0, -0.23, 0, 6.58, 1.21, 4.1)
    add(0x8acb3a, 0, 0.17, 0, 5.68, 1.12, 3.44)
    add(0x60b331, s * 1.7, 0.3, -0.35, 3.88, 1.63, 2.95)
    for (let j = 0; j < 18; j++) {
      const x = (rand() - 0.5) * 9,
        z = rand() * 2.8 - 1.4
      const r = 0.28 + rand() * 0.56
      add([0x209960, 0x44c958, 0xa0d539][j % 3]!, x, 1.09, z, r, r * 1.3, r, bush, 0, j)
      if (j % 3 === 1) add(0xffb717, x, 1.17 + r, z + 0.16, 0.19, 0.18, 0.19)
    }
    for (let j = 0; j < 11; j++) {
      const angle = j * 0.43
      add(
        0xb49580,
        5.81 * Math.sin(angle),
        0.29,
        3.48 * Math.cos(angle),
        0.48,
        rand() * 0.55 + 0.13,
        0.4,
        stone,
        0,
        j,
      )
    }
    if (i % 4 === 0 || i % 4 === 3) {
      const x = -s * 2.3
      for (let j = 0; j < 5; j++) {
        const r = 0.64 - j * 0.054
        add(j % 2 ? 0xef3c32 : 0xfffbdf, x, 1.44 + j * 0.55, 0, r, 0.56, r, towerBand)
        for (const a of [0, (-s * Math.PI) / 2]) {
          const dx = Math.sin(a),
            dz = Math.cos(a)
          add(0xfed467, x + dx * r, 1.44 + j * 0.55, dz * r, 0.225, 0.326, 0.079, cube, 0, a)
          add(
            0x15456b,
            x + dx * (r + 0.04),
            1.44 + j * 0.55,
            dz * (r + 0.04),
            0.147,
            0.248,
            0.05,
            cube,
            0,
            a,
          )
        }
      }
      add(0x174c76, x, 3.98, 0, 0.68, 0.14, 0.68, cylinder)
      add(0xfdf1c2, x, 4.3, 0, 1, 1, 1, railing)
      for (let n = 0; n < 10; n++) {
        const a = (n * Math.PI) / 5
        add(0x18446d, x + 0.64 * Math.cos(a), 4.16, 0.64 * Math.sin(a), 0.036, 0.3, 0.036, cube)
      }
      add(0x163d5b, x, 4.58, 0, 0.58, 0.08, 0.58, cylinder)
      add(0xffed72, x, 4.34, 0, 0.39, 0.62, 0.39, cylinder)
      for (const dx of [-0.34, 0.34]) add(0x224264, x + dx, 4.33, 0.18, 0.04, 0.62, 0.04, cylinder)
      add(0xe93627, x, 4.86, 0, 0.68, 0.59, 0.68, cone)
      add(0xffcc3d, x, 5.2, 0, 0.11, 0.15, 0.11)
    } else {
      for (let j = 0; j < 4; j++) {
        const x = (j - 1.5) * 1.45,
          h = 1.8 + rand()
        add(0xffefca, x, h, -0.14, 1.15, 1.4, 1, cube)
        add(j % 2 ? 0x198dd6 : 0xf4522e, x, h + 0.97, -0.14, 1.03, 0.81, 1.03, cone)
        add(0xf7cf8f, x, h + 0.63, -0.14, 1.26, 0.11, 1.12, cube)
        add(0x813c32, x, h - 0.41, 0.38, 0.28, 0.58, 0.08, cube)
        for (const dx of [-0.28, 0.28]) {
          add(0x276092, x + dx, h + 0.22, 0.38, 0.28, 0.36, 0.052, cube)
          add(0x87e3ff, x + dx, h + 0.25, 0.412, 0.19, 0.21, 0.025, cube)
          add(0xffae44, x + dx, h + 0.016, 0.43, 0.35, 0.065, 0.14, cube)
        }
      }
    }
    for (const x of [-3.7, 3.7]) {
      add(0x995226, x, 1.9, 1, 0.13, 2.14, 0.13, cylinder, 0.15 * s)
      for (let j = 0; j < 8; j++) {
        const a = (j * Math.PI) / 4
        add(
          j % 2 ? 0x19a553 : 0x75c92e,
          x - 0.15 * s + 0.67 * Math.cos(a),
          2.93,
          1 - 0.67 * Math.sin(a),
          0.95,
          0.86,
          0.36,
          leaf,
          0.05,
          a,
        )
      }
    }
    finish()
  }
  const boats = [sailboat(1), sailboat(-1), sailboat(1)]
  scene.add(...boats)
  const balloons = [balloon(0xff5323), balloon(0xffad09), balloon(0xed3788)]
  scene.add(...balloons)
  return (time: number, travel: number, sunset: number, aspect: number, reef: number) => {
    cloud.position.x = 3 * Math.sin(time * 0.056)
    sea.material.uniforms.clock!.value = time
    sea.material.uniforms.distanceRun!.value = travel
    sea.material.uniforms.sunset!.value = sunset
    sea.material.uniforms.reef!.value = reef
    boats.forEach((boat, i) => {
      const z = travel - 112 - i * 22
      boat.visible = z < 7 && z > -54
      boat.position.set((i % 2 ? 1 : -1) * (2.55 + 0.57 * Math.sin(i + time * 0.43)), -4.28, z)
      boat.rotation.z = 0.12 * Math.sin(time * 1.64 + i)
      boat.rotation.y = 0.39 * Math.sin(i + time * 0.48)
    })
    islands.forEach((g, i) => {
      g.position.z = 12 - T.MathUtils.euclideanModulo(18 + i * 6 - travel, 72)
    })
    balloons.forEach((g, i) => {
      const z = [-11, -16, -24][i]!,
        h = (10 - z) * 0.728
      g.position.set(
        (i === 0 ? -0.405 : i === 1 ? 0.386 : 0.14) * aspect * h + 0.43 * Math.sin(time * 0.27 + i),
        h * (i === 2 ? 0.105 : 0.31) + 0.33 * Math.sin(time * 0.61 + i),
        z,
      )
      g.rotation.z = Math.sin(time * 0.6 + i) * 0.07
      g.scale.setScalar(i === 2 ? 0.65 : 1)
    })
  }
}
