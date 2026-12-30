import { ripples } from './atmosphere'
import { alpine, profile, boulder, canopy, frond, packScenery, type Placements } from './landscape'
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

export function coast(scene: T.Group, weather: T.Texture) {
  let seed = 937
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const peaks = cluster(scene, true)
  const mountain = alpine()
  for (let i = 0; i < 36; i++) {
    const x = rand() * 105 - 52
    const h = 4 + rand() * 6
    if (Math.abs(x - 2) < 9) continue
    peaks.add(
      i % 2 ? 0x57bea0 : 0x60afd5,
      x,
      -6,
      -44 - rand() * 24,
      5 + rand() * 7,
      h * 2.45,
      6,
      mountain,
      0,
      i,
    )
  }
  peaks.finish()
  const shore = Array.from({ length: 12 }, () => new T.Vector2())
  const sea = new T.Mesh(
    new T.PlaneGeometry(190, 115),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        clock: { value: 0 },
        weather: { value: weather },
        shore: { value: shore },
        distanceRun: { value: 0 },
        sunset: { value: 0 },
        reef: { value: 0 },
        volcanic: { value: false },
      },
      vertexShader: `
 varying vec3 v;
 void main(){v=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(v,1.);}`,
      fragmentShader: `
 varying vec3 v;
 ${ripples}
 uniform float distanceRun,sunset,reef;
 uniform bool volcanic;
 uniform vec2 shore[12];
 void main(){
   vec2 p=vec2(v.x,v.z-distanceRun);
   vec3 wave=waves(p);
   float d=250.;
   for(int i=0;i<12;i++){
     vec2 q=(v.xz-shore[i])*vec2(1.,1.59);
     d=min(d,dot(q,q));
   }
   d=sqrt(d)-6.4+wave.x*.32;
   float farMix=smoothstep(4.,68.,-v.z);
   float shallows=1.-smoothstep(-.2,3.8,d);
   vec3 water=mix(vec3(.002,.225,.49),vec3(.008,.825,.73),shallows);
   float bed=texture2D(weather,p*.065).g;
   water+=vec3(.005,.16,.12)*bed;
   water=mix(water,vec3(.02,.8,.65),reef*smoothstep(.31,.82,bed));
   water=mix(water,vec3(.89,.38,.27),reef*.65*smoothstep(.8,.98,bed));
   water+=vec3(.08,.24,.25)*wave.y;
   float path=exp(-abs(v.x+4.+wave.x*4.)*.43);
   water=mix(water,vec3(.33,.18,.43),sunset*.62);
   water+=path*mix(vec3(.08,.17,.21),vec3(.99,.45,.1),sunset)*(.63+wave.y);
   water+=wave.z*vec3(.66,.89,.98)*(.38+path);
   float foam=1.-smoothstep(.025,.25,abs(d-.05-.094*sin(clock*2.+p.x)));
   foam+=.45*(1.-smoothstep(.02,.15,abs(d-.54+wave.y*.4)));
   water=mix(water,vec3(.83,1.,.96),min(foam,1.));
   water=mix(water,mix(vec3(.47,.84,1.),vec3(.95,.55,.31),sunset),farMix);
   if(volcanic){
      water=mix(water,vec3(.05,.06,.17),.65);
      water+=vec3(.88,.25,.035)*(path*.52+shallows*.39)*(.72+wave.y);
      water+=.37*wave.z;
      water=mix(water,vec3(.84,.43,.26),farMix);
   }
   gl_FragColor=vec4(water,1.-smoothstep(44.,92.,-v.z));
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
  const beach = profile(
    [
      [-0.28, 6.67, 0x41c1af],
      [0.04, 6.39, 0xe8aa5d],
      [0.13, 6.22, 0xffdc85],
      [0.38, 5.82, 0xffe5a4],
      [0.44, 5.69, 0xc88f4b],
      [0.48, 5.68, 0x40742a],
      [0.61, 5.57, 0x60b02f],
      [0.72, 5.41, 0xb3de47],
      [0.9, 4.78, 0x85c939],
      [1.09, 3.82, 0x55b53e],
      [1.24, 2.32, 0x9dd343],
      [1.31, 0, 0x69bc31],
    ],
    56,
    0,
  )
  const grass = beach.getAttribute('color'),
    soil = beach.getAttribute('position')
  for (let i = 0; i < soil.count; i++) {
    const x = soil.getX(i),
      z = soil.getZ(i),
      y = soil.getY(i)
    const palm = Math.hypot(Math.abs(x) - 3.72, z - 1.59)
    const shade = 1 - 0.63 * Math.exp((-palm * palm) / 1.3) - 0.26 * Math.exp((-z * z) / 2)
    grass.setXYZ(i, grass.getX(i) * shade, grass.getY(i) * shade, grass.getZ(i) * shade)
    const ripple = 1 + 0.024 * Math.sin(x * 1.7 + z) * Math.cos(z * 0.83)
    soil.setXYZ(i, x * ripple, y + Math.max(0, y - 0.13) * 0.072 * Math.sin(x * 2 + z), z * ripple)
  }
  beach.computeVertexNormals()
  const islands: T.Group[] = []
  for (let i = 0; i < 12; i++) {
    const island = new T.Group()
    scene.add(island)
    islands.push(island)
    const s = i % 2 ? 1 : -1
    island.position.set(s * (8.7 + rand() * 3), -4.3, 0)
    const { add, finish, cylinder, cone, cube } = cluster(island, true)
    add(0xffffff, 0, 0, 0, 1, 1, 0.63, beach)
    for (let j = 0; j < 18; j++) {
      const x = (rand() - 0.5) * 9,
        z = rand() * 2.8 - 1.4
      const r = 0.28 + rand() * 0.56
      add([0x209960, 0x44c958, 0xa0d539][j % 3]!, x, 1.09, z, r, r * 1.3, r, bush, 0, j)
      if (j % 3 === 1)
        for (let k = 0; k < 4; k++) {
          const a = k * 2.4
          add(
            k % 2 ? 0xff7843 : 0xffc52e,
            x + 0.31 * r * Math.cos(a),
            1.09 + r * (0.83 + 0.19 * Math.sin(a)),
            z + 0.44 * r,
            0.084,
            0.082,
            0.084,
          )
        }
    }
    for (let j = 0; j < 11; j++) {
      const angle = j * 2.4
      add(
        0xb49580,
        6.01 * Math.sin(angle),
        0.19,
        3.79 * Math.cos(angle),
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
          h = 1.77 + 0.21 * rand()
        add(0xffefca, x, h, -0.14, 1.15, 1.4, 1, cube)
        const roof = j % 2 ? 0x1183b7 : 0xe54a2e
        for (const side of [-1, 1]) {
          add(roof, x + side * 0.35, h + 0.89, -0.14, 0.91, 0.14, 1.28, cube, -side * 0.616)
          add(0xfef5c3, x + side * 0.35, h + 0.85, 0.52, 0.91, 0.087, 0.09, cube, -side * 0.616)
        }
        add(0xffc974, x, h + 0.655, 0.34, 0.72, 0.72, 0.09, cube, Math.PI / 4)
        add(0x195274, x, h + 0.85, 0.405, 0.102, 0.102, 0.032)
        add(0xb25736, x + 0.39, h + 1.02, -0.28, 0.18, 0.59, 0.19, cube)
        add(0x663339, x + 0.39, h + 1.31, -0.28, 0.24, 0.07, 0.23, cube)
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
      for (let j = 0; j < 6; j++)
        add(
          0xd38b4e,
          x - (j - 3) * 0.045 * s,
          1.9 + (j - 3) * 0.3,
          1,
          0.139,
          0.061,
          0.139,
          cylinder,
          0.15 * s,
        )
      for (let j = 0; j < 12; j++) {
        const a = j * 2.4 + i
        add(
          j % 2 ? 0x19a553 : 0x75c92e,
          x - 0.15 * s + 0.79 * Math.cos(a),
          2.94 + (j % 3) * 0.16,
          1 - 0.79 * Math.sin(a),
          0.87,
          0.72,
          0.32,
          leaf,
          -0.14 + (j % 3) * 0.18,
          a,
        )
      }
    }
    finish()
  }
  // 玄武岩柱单独成组，复用海岛坐标和岸线，无需再绘制一层海面。
  const basalt = profile(
    [
      [-0.5, 0.98, 0x18213c],
      [-0.32, 1, 0x282340],
      [0.23, 0.91, 0x47304a],
      [0.39, 0.93, 0x602e39],
      [0.48, 0.81, 0xa55341],
      [0.5, 0, 0x63354a],
    ],
    7,
    0.08,
  )
  const basaltMaterial = new T.MeshLambertMaterial({ vertexColors: true })
  const makeRocks = () =>
    islands.map((_, i) => {
      const block = new T.Group()
      const { add, pack } = cluster(block, true)
      add(0x604152, 0, -0.45, 0, 6.57, 1.28, 4.14, stone)
      for (let j = 0; j < 31; j++) {
        const a = j * 2.4,
          r = Math.sqrt(j / 31)
        const x = 5.69 * r * Math.cos(a),
          z = 3.32 * r * Math.sin(a)
        const h = 0.64 + (1 - r) * (0.5 + 0.5 * Math.cos(j * 9 + i)) * (4 + (i % 4))
        const w = 0.79 + 0.28 * Math.sin(j * 3 + i)
        add(0xffffff, x, h * 0.5 - 0.18, z, w, h, w, basalt, 0, j)
        if (j % 4 === 0) add(0xff6820, x, 0.1, z, w * 1.17, 0.18, w * 1.17, stone)
      }
      const rocks = new T.Mesh(pack(), basaltMaterial)
      scene.add(rocks)
      return rocks
    })
  let volcanicShore: ReturnType<typeof makeRocks> | undefined
  const boats = [sailboat(1), sailboat(-1), sailboat(1)]
  scene.add(...boats)
  const balloons = [balloon(0xff5323), balloon(0xffad09), balloon(0xed3788)]
  scene.add(...balloons)
  return (
    time: number,
    travel: number,
    sunset: number,
    aspect: number,
    reef: number,
    volcanic: boolean,
  ) => {
    if (volcanic) volcanicShore ??= makeRocks()
    sea.material.uniforms.volcanic!.value = volcanic
    sea.material.uniforms.clock!.value = time
    sea.material.uniforms.distanceRun!.value = travel
    sea.material.uniforms.sunset!.value = sunset
    sea.material.uniforms.reef!.value = reef
    boats.forEach((boat, i) => {
      const z = travel - 112 - i * 22
      boat.visible = !volcanic && z < 7 && z > -54
      boat.position.set((i % 2 ? 1 : -1) * (2.55 + 0.57 * Math.sin(i + time * 0.43)), -4.28, z)
      boat.rotation.z = 0.12 * Math.sin(time * 1.64 + i)
      boat.rotation.y = 0.39 * Math.sin(i + time * 0.48)
    })
    islands.forEach((g, i) => {
      g.position.z = 12 - T.MathUtils.euclideanModulo(18 + i * 6 - travel, 72)
      g.visible = !volcanic
      const rocks = volcanicShore?.[i]
      if (rocks) {
        rocks.visible = volcanic
        if (volcanic) rocks.position.copy(g.position)
      }
      shore[i]!.set(g.position.x, g.position.z)
    })
    balloons.forEach((g, i) => {
      g.visible = !volcanic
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
