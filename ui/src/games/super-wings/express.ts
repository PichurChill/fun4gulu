import { ripples } from './atmosphere'
import { alpine, canopy, evergreen, mesa } from './landscape'
import { facadeAtlas, towers } from './facade'
import * as T from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { cluster } from './coast'

export function freight() {
  const group = new T.Group()
  const box = new RoundedBoxGeometry(0.84, 0.74, 0.74, 3, 0.066)
  const ribbon = new T.MeshStandardMaterial({ color: 0xec3821 })
  const gold = new T.MeshStandardMaterial({ color: 0xffc329 })
  const bow = new T.TorusGeometry(0.116, 0.035, 8, 24)
  group.add(
    new T.Mesh(box, gold),
    new T.Mesh(new T.BoxGeometry(0.142, 0.758, 0.769), ribbon),
    new T.Mesh(new T.BoxGeometry(0.865, 0.142, 0.767), ribbon),
  )
  for (const side of [-1, 1]) {
    const loop = new T.Mesh(bow, ribbon)
    loop.position.set(side * 0.128, 0.443, 0)
    loop.scale.set(1.22, 0.65, 1)
    loop.rotation.z = side * 0.52
    group.add(loop)
  }
  return group
}
export function thunder() {
  const group = new T.Group()
  const { add, finish } = cluster(group)
  for (let i = -1; i <= 1; i++)
    add(i === 0 ? 0x655399 : 0x524588, i * 0.413, 0.13, 0, 0.4, i ? 0.312 : 0.524, 0.34)
  finish()
  const shape = new T.Shape()
  shape.moveTo(0.04, 0.16)
  shape.lineTo(-0.34, -0.425)
  shape.lineTo(-0.04, -0.425)
  shape.lineTo(-0.17, -0.81)
  shape.lineTo(0.39, -0.21)
  shape.lineTo(0.105, -0.21)
  shape.lineTo(0.31, 0.16)
  shape.closePath()
  const bolt = new T.Mesh(
    new T.ExtrudeGeometry(shape, {
      depth: 0.05,
      bevelThickness: 0.02,
      bevelSize: 0.017,
      bevelSegments: 3,
    }),
    new T.MeshBasicMaterial({ color: 0xffea36 }),
  )
  bolt.position.z = 0.34
  group.add(bolt)
  return group
}
function cottage(snow: boolean) {
  const group = new T.Group()
  const { add, finish, cube, cylinder } = cluster(group, snow)
  add(0xffe1a6, 0, 0.325, 0, 0.93, 0.65, 0.79, cube)
  add(0xb95432, 0, 0.228, 0.4, 0.24, 0.458, 0.05, cube)
  for (const s of [-1, 1]) {
    add(0xc93425, s * 0.264, 0.797, 0, 0.727, 0.146, 0.996, cube, -s * 0.666)
    if (snow) add(0xf6ffff, s * 0.264, 0.86, 0, 0.746, 0.085, 1.018, cube, -s * 0.666)
    add(0x683c43, 0.314 * s, 0.355, 0.4, 0.228, 0.26, 0.048, cube)
    add(0xffb819, 0.314 * s, 0.355, 0.43, 0.176, 0.208, 0.02, cube)
  }
  if (snow) {
    for (const s of [-1, 1]) {
      add(0x743942, s * 0.435, 0.34, 0, 0.07, 0.68, 0.82, cube)
      add(0x813924, 0.314 * s, 0.355, 0.45, 0.024, 0.22, 0.015, cube)
      add(0x813924, 0.314 * s, 0.355, 0.45, 0.2, 0.024, 0.015, cube)
      add(0xffcf51, 0.314 * s, 0.62, 0.45, 0.056, 0.056, 0.056)
    }
    for (let j = -3; j <= 3; j++) {
      add(j % 2 ? 0xff9142 : 0xfffbb6, j * 0.116, 0.64, 0.474, 0.031, 0.034, 0.031)
      add(0xa66037, j * 0.116, 0.575, 0.41, 0.096, 0.034, 0.04, cube)
    }
    add(0xffe1a6, 0, 0.685, 0, 0.53, 0.53, 0.785, cube, Math.PI / 4)
    add(0x903f31, 0, 0.665, 0.42, 0.11, 0.11, 0.027)
    add(0xffe64a, 0, 0.665, 0.45, 0.081, 0.081, 0.021)
    add(0xfffbf0, 0, 0.043, 0.54, 0.44, 0.08, 0.34, cube)
  }
  add(0x933927, 0.316, 0.933, -0.157, 0.089, 0.42, 0.1, cylinder)
  finish()
  return group
}
export function mailbox() {
  const house = cottage(false)
  house.position.y = -0.493
  const group = new T.Group()
  group.add(house)
  return group
}

function skyline(stage: number, mountain: T.BufferGeometry, rock: T.BufferGeometry) {
  const group = new T.Group()
  const { add, finish, cube } = cluster(group, true)
  for (let i = 0; i < 22; i++) {
    const x = (i - 10.5) * 3.4,
      h = 6 + 5 * Math.sin(i * 93.3)
    if (stage === 0) {
      add(i % 2 ? 0x5690cd : 0x4282b7, x, h / 2 - 4.3, -44, 3.2, h, 4, cube)
      add(0xc5f6ff, x, h - 4.3, -44, 3.28, 0.25, 4.14, cube)
      for (let floor = 1; floor < h; floor += 1.12)
        add(
          (floor + i) % 3 < 1 ? 0xffebbb : 0x99dcff,
          x,
          floor - 4.3,
          -41.97,
          2.81,
          0.36,
          0.08,
          cube,
        )
      add(0x356ba8, x, h - 4, -44, 0.19, 2.7, 0.19, cube)
    } else {
      const snowy = stage === 2
      if (Math.abs(x - 2) < 9) {
        add(
          snowy ? 0xd3edff : 0xffc4a1,
          x,
          -4,
          -75,
          6,
          6 + h * 0.7,
          4,
          snowy ? mountain : rock,
          0,
          i,
        )
        continue
      }
      add(
        snowy ? 0xffffff : 0xfbbca6,
        x,
        -4.3,
        -46,
        7,
        1.6 * h + 9,
        6,
        snowy ? mountain : rock,
        0,
        i,
      )
    }
  }
  if (stage === 0) {
    add(0xe24c2e, 0, -2.23, -26, 23, 0.42, 1.35, cube)
    add(0xfff0cf, 0, -2.01, -26, 23, 0.18, 1.5, cube)
    for (const s of [-1, 1]) {
      const x = s * 5.9
      add(0xed472d, x, 0.06, -26, 0.77, 8.8, 1.16, cube)
      add(0x9a3031, x, 0.72, -25.4, 0.44, 6.42, 0.1, cube)
      for (const y of [-3.86, -2.35, 0.08, 2.14, 4.24]) {
        add(0xff7045, x, y, -26, 1.03, 0.27, 1.48, cube)
        add(0xffe1a6, x, y + 0.13, -26, 1.06, 0.085, 1.52, cube)
      }
      add(0x416184, x, -4.04, -26, 1.58, 0.71, 2.1, cube)
      for (const side of [-1, 1])
        add(0xff8656, x + side * 0.3, 0.84, -25.36, 0.12, 6.75, 0.14, cube)
      add(0xee4624, s * 8.63, 1.12, -26, 0.24, 8.14, 0.24, cube, s * 0.73)
      add(0xffdb5b, s * 5.9, 4.61, -26, 0.54, 0.54, 0.54)
      add(0xff6946, s * 5.9, 4.6, -26, 0.84, 0.068, 0.188, cube)
    }
    for (let j = -12; j <= 12; j++) {
      const y = 1 + 3.18 * (j / 12) ** 2
      add(0xfff0cf, j * 0.49, (y - 1.95) / 2, -26, 0.074, y + 1.95, 0.08, cube)
    }
    for (let j = -11; j <= 11; j++) {
      add(0xb13328, j * 0.96, -2.63, -25.46, 1.14, 0.13, 0.18, cube, (j % 2 ? 1 : -1) * 0.58)
      add(0xffdb68, j * 0.96, -1.88, -25.35, 0.082, 0.092, 0.082)
    }
    add(0xe25131, 0, -2.92, -25.46, 22.2, 0.14, 0.19, cube)
    const arc = new T.QuadraticBezierCurve3(
      new T.Vector3(-5.9, 4.18, -26),
      new T.Vector3(0, -2.18, -26),
      new T.Vector3(5.9, 4.18, -26),
    )
    group.add(
      new T.Mesh(
        new T.TubeGeometry(arc, 48, 0.14, 8),
        new T.MeshStandardMaterial({ color: 0xef432c }),
      ),
    )
    const rainbow = [0xff5454, 0xffac24, 0xffed57, 0x4ed889, 0x4db8ff, 0xa88eff]
    rainbow.forEach((color, j) => {
      const band = new T.Mesh(
        new T.TorusGeometry(14 - j * 0.44, 0.25, 8, 96, Math.PI),
        new T.MeshBasicMaterial({ color, transparent: true, opacity: 0.72, fog: false }),
      )
      band.position.set(0, -2, -34)
      group.add(band)
    })
  }
  finish()
  return group
}

function district(index: number, biome: number, kit: ReturnType<typeof sceneryKit>) {
  const block = new T.Group()
  const { add, finish, cube, cylinder } = cluster(block, true)
  const s = index % 2 ? 1 : -1

  // 河道两侧交错布置，地标随飞行距离越过镜头。
  if (biome === 0) {
    const walls = towers(block, kit.atlas)
    add(0x5099b5, 0, -0.5, 0, 10, 1, 13, cube)
    add(0xffece0, 0, 0, 0, 10, 0.21, 13, cube)
    for (let j = 0; j < 4; j++) {
      const x = (j % 2 ? 2.04 : -1.8) + s * (index % 3 === 1 ? 0.58 : 0),
        z = j < 2 ? -2.72 : 2.69
      const floors = 2 + ((index * 5 + j * 3) % 9),
        h = floors * 0.82
      walls.add(x, z, h, (index + j) % 4, floors)
      add(0xfff6ed, x, h, z, 3.2, 0.25, 3.52, cube)
      add(0xabcfe2, x, h + 0.23, z, 1.25, 0.46, 1.32, cube)
      for (const dx of [-1.48, 1.48])
        for (const dz of [-1.67, 1.67]) add(0xfff6d9, x + dx, h * 0.5, z + dz, 0.14, h, 0.14, cube)
      add(0x47668b, x, h + 0.48, z, 1.36, 0.09, 1.41, cube)
      for (let n = -2; n <= 2; n++)
        add(0x6c8cad, x + 0.2 * n, h + 0.28, z + 0.67, 0.09, 0.26, 0.05, cube)
      if (j % 2 === (s > 0 ? 1 : 0)) {
        add(0x185092, x, h + 0.86, z, 0.058, 1.5, 0.058, cylinder)
        add(0xff6c38, x, h + 1.6, z, 0.11, 0.11, 0.11)
      } else {
        for (let k = 0; k < 7; k++)
          add(
            k % 2 ? 0xfff4dc : 0xfb4742,
            x - s * 1.73,
            1.58,
            z + (k - 3) * 0.4,
            0.64,
            0.15,
            0.4,
            cube,
            s * 0.25,
          )
        add(0x214272, x - s * 1.54, 0.73, z, 0.08, 1.35, 2.68, cube)
        for (const dz of [-0.84, 0, 0.84])
          add(0x59bdda, x - s * 1.59, 0.75, z + dz, 0.04, 1.12, 0.74, cube)
      }
    }
    walls.finish()
    add(0x30759c, -4.9 * s, 0.22, 0, 0.14, 0.21, 13, cube)
    for (let n = 0; n < 13; n++) add(0xfffaf0, -4.9 * s, 0.37, n - 6, 0.18, 0.22, 0.13, cube)
    for (let i = 0; i < 5; i++) {
      const tz = i * 2.43 - 4.76
      if (index % 3 === 1 && i > 0 && i < 4) {
        add(0x264461, -4.04 * s, 0.18, tz, 1.05, 0.16, 1.88, cube)
        add(0xffebc0, -4.04 * s, 0.3, tz, 1.18, 0.14, 1.97, cube)
        for (let k = 0; k < 3; k++)
          add(0x33a769, -4.04 * s, 0.47, tz + 0.52 * (k - 1), 0.46, 0.35, 0.41, kit.tree, 0, k)
        continue
      }
      add(0x83a8a2, -4.17 * s, 0.13, tz, 0.71, 0.035, 0.72, cylinder)
      add(0x905339, -4.17 * s, 0.65, tz, 0.083, 1.24, 0.083, cylinder)
      add(i % 2 ? 0x63d67e : 0x36c594, -4.17 * s, 1.58, tz, 0.67, 0.87, 0.66, kit.tree, 0, i)
      add(0xa6e464, -4.1 * s, 1.92, tz + 0.24, 0.47, 0.56, 0.49, kit.tree, 0.2, i)
    }
  } else if (biome === 1) {
    const ridge = kit.ridge
    add(0xf8b050, 0, -0.41, 0, 6.22, 0.9, 7.34)
    for (let j = 0; j < 4; j++) {
      const x = j % 2 ? 2.06 : -1.92,
        z = j < 2 ? -2.54 : 2.43
      const h = 2 + ((index * 7 + j * 3) % 8),
        twist = (index * 47 + j) * 0.67
      add(0xffffff, x, h * 0.5, z, 3.36, h, 3.38, kit.mesa, 0, twist)
      add(0xffd7bf, x - s * 1.32, h * 0.29, z + 1.2, 1.78, h * 0.58, 1.91, kit.mesa, 0, twist + 0.9)
      for (let a = 0; a < 4; a++)
        add(
          0xe17939,
          x - s * 2.24,
          0.38,
          z + a * 0.91,
          0.67,
          0.54 + 0.24 * Math.cos(a),
          0.81,
          ridge,
        )
    }
    for (let j = 0; j < 3; j++) {
      if ((index + j) % 3 !== 1) continue
      const x = -s * 5.62,
        z = (j - 1) * 2.6
      add(0xe07844, x + s * 0.22, 0.06, z, 1.28, 0.57, 1.02, ridge)
      add(0xffad55, x, 0.51, z, 0.4, 0.17, 0.42, ridge)
      add(0x279968, x, 1.16, z, 0.154, 1.65, 0.154, cylinder)
      add(0x51b962, x, 1.92, z, 0.155, 0.19, 0.155)
      add(0xff4563, x, 2.1, z, 0.103, 0.094, 0.103)
      for (const a of [-1, 1]) {
        add(0x258756, x + a * 0.22, 1.22 + a * 0.19, z, 0.34, 0.124, 0.118)
        add(0x48bb65, x + a * 0.435, 1.735 + a * 0.19, z, 0.103, 0.135, 0.103)
        add(0x279968, x + a * 0.435, 1.46 + a * 0.19, z, 0.102, 0.55, 0.102, cylinder)
      }
    }
  } else {
    add(0xd5ecff, 0, -0.29, 0, 6.38, 1, 7.67)
    add(0xffffff, 2 * s, 0.6, 0, 4, 8 + (index % 3) * 3, 4, kit.mountain, 0, index)
    const home = cottage(true)
    home.rotation.y = -s * 0.52
    for (let u = 0; u < 6; u++) {
      const x = -s * 4.86,
        z = u * 0.65 - 4.9
      add(0x804348, x, 0.92, z, 0.14, 0.84, 0.14, cube)
      add(0xf5feff, x, 1.35, z, 0.18, 0.1, 0.18, cube)
    }
    add(0x9a5949, -s * 4.86, 1.1, -3.28, 0.13, 0.14, 3.4, cube)
    add(0xffffff, -s * 4.86, 1.2, -3.28, 0.16, 0.08, 3.4, cube)

    home.scale.setScalar(2.48)
    home.position.set(-s * 3.75, 0.31, 0.88)
    add(0xd3eeff, -s * 3.75, 0.08, 0.88, 2.15, 0.32, 2.22)
    block.add(home)
    for (let j = 0; j < 9; j++) {
      const x = -s * (j % 2 ? 4.62 : 2.32),
        z = ((j * 7) % 11) - 5
      if ((z > -1.1 && z < 3.7) || (j + index) % 4 === 0) continue
      const h = 0.83 + ((j + index * 3) % 5) * 0.21
      add(0x90b2d2, x, 0.16, z, 0.85 * h, 0.12, 0.75 * h)
      for (let k = 0; k < 3; k++) {
        const r = (0.81 - k * 0.18) * h
        add(
          0xffffff,
          x,
          1.03 + k * 0.59 * h,
          z,
          r,
          (1.17 + 0.15 * k) * h,
          r,
          kit.pine,
          0,
          j + k * 0.45,
        )
      }
    }
  }
  finish()
  return block
}

function sceneryKit() {
  return {
    ridge: new T.DodecahedronGeometry(1),
    mesa: mesa(),
    mountain: alpine(),
    tree: canopy(),
    pine: evergreen(),
    atlas: facadeAtlas(),
  }
}
export function expressWorld(parent: T.Scene, weather: T.Texture) {
  const world = new T.Group()
  parent.add(world)
  const kit = sceneryKit()
  const skies = [0, 1, 2].map((i) => skyline(i, kit.mountain, kit.mesa))
  world.add(...skies)
  const blocks = Array.from({ length: 8 }, (_, i) =>
    [0, 1, 2].map((b) => {
      const g = district(i, b, kit)
      world.add(g)
      return g
    }),
  )
  const river = new T.Mesh(
    new T.PlaneGeometry(160, 112),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        weather: { value: weather },
        clock: { value: 0 },
        snowfield: { value: false },
        harbor: { value: false },
        bankScale: { value: 1 },
        travel: { value: 0 },
        tint: { value: new T.Color() },
      },
      vertexShader: `varying vec3 p;void main(){p=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
      fragmentShader: `
 ${ripples}
 varying vec3 p;uniform vec3 tint;uniform float travel,bankScale;uniform bool harbor,snowfield;
 void main(){float z=p.z-travel;
 vec3 ripple=waves(vec2(p.x,z));
 float glint=ripple.y*2.4+ripple.x;

 float bank=smoothstep(3.6,6.8,abs(p.x)/bankScale+.14*glint);
 float path=1.-smoothstep(.3,3.8,abs(p.x+.8+glint*.41));
 vec3 col=mix(tint*.66,tint*1.17,1.-bank);
 col+=vec3(.06,.13,.18)*path*(.61+.23*glint);
 col+=vec3(.26,.41,.44)*ripple.z;
 col=mix(col,vec3(.014,.12,.21),.36*bank);
 float reflection=smoothstep(1.,5.2,abs(p.x)/bankScale+.45*glint);
 if(snowfield){
   col=mix(col,vec3(.018,.054,.205),.7*reflection);
   col+=vec3(.005,.21,.19)*exp(-abs(p.x+1.2+glint)*1.55);
 }else if(!harbor){
   col=mix(col,vec3(.47,.132,.044),.51*reflection);
   col+=vec3(.42,.24,.07)*exp(-abs(p.x+2.3+glint)*.92);
 }else col*=1.-.22*reflection;
 // 用水面反射方向与桥的立面求交，不引入额外的场景渲染。
 if(harbor && p.z > -26.){
   vec3 ray=reflect(p-cameraPosition,vec3(0.,1.,0.));
   vec2 bridge=p.xy+ray.xy*((-26.-p.z)/ray.z)+vec2(.24,.38)*glint;
   float pier=(1.-smoothstep(.28,.63,abs(abs(bridge.x)-5.9)))*step(bridge.y,4.45);
   float deck=(1.-smoothstep(.24,.61,abs(bridge.y+2.4)))*step(abs(bridge.x),11.5);
   float cable=(1.-smoothstep(.08,.39,abs(bridge.y-1.-3.18*pow(abs(bridge.x)/5.9,2.))))*step(abs(bridge.x),5.9);
   col=mix(col,vec3(.76,.19,.105),max(max(pier,deck),cable)*(.27+.053*glint));
 }
 gl_FragColor=vec4(mix(col,vec3(.61,.77,.87),smoothstep(5.,72.,-p.z)),1.-smoothstep(56.,89.,-p.z));
 #include <colorspace_fragment>
 }`,
    }),
  )
  river.rotation.x = -Math.PI / 2
  river.position.set(0, -4.32, -37)
  world.add(river)
  const flakes = new T.BufferGeometry()
  const xyz: number[] = []
  for (let i = 0; i < 600; i++)
    xyz.push(Math.sin(i * 94.7) * 19, Math.cos(i * 56.18) * 12, -((i * 7.632) % 42))
  flakes.setAttribute('position', new T.Float32BufferAttribute(xyz, 3))
  const snow = new T.Points(
    flakes,
    new T.PointsMaterial({ size: 0.073, color: 0xffffff, transparent: true, opacity: 0.84 }),
  )
  world.add(snow)
  return {
    world,
    draw(travel: number, stage: number, progress: number, aspect: number, time: number) {
      river.material.uniforms.clock!.value = time
      const bankScale = Math.min(1, Math.max(0.43, aspect))
      river.material.uniforms.bankScale!.value = bankScale
      river.material.uniforms.snowfield!.value = stage === 2
      river.material.uniforms.harbor!.value = stage === 0
      skies.forEach((g, i) => {
        g.visible = stage === i
      })
      const palette = [0x0db8d1, 0x279898, 0x496fbf]
      river.material.uniforms.travel!.value = travel
      river.material.uniforms.tint!.value.setHex(palette[stage]!)
      snow.visible = stage === 2
      if (snow.visible) {
        const p = flakes.getAttribute('position')
        for (let j = 0; j < p.count; j++) {
          p.setY(j, 12 - T.MathUtils.euclideanModulo(12 - xyz[3 * j + 1]! + travel * 0.45, 24))
          p.setZ(j, 6 - T.MathUtils.euclideanModulo(6 - xyz[3 * j + 2]! - travel, 48))
        }
        p.needsUpdate = true
      }
      blocks.forEach((variants, i) => {
        const z = 12 - T.MathUtils.euclideanModulo(18 + i * 6.5 - travel, 52)
        // 在段落切换时让新的地貌由地平线推进至近景。
        const kind = stage > 0 && z > progress * 32 - 37 ? stage - 1 : stage
        variants.forEach((g, b) => {
          g.visible = b === kind
          if (g.visible)
            g.position.set(
              (i % 2 ? 1 : -1) * (5 + bankScale * (5.3 + 0.95 * Math.sin(i * 1.7))),
              -4.31,
              z,
            )
        })
      })
    },
  }
}
