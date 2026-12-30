import * as T from 'three'
import { packScenery, type Placements } from './landscape'

// 同一截面沿半圆扫掠，正面压边、内壁、背板都保留真实厚度。
function vault(radius: number, thickness: number, depth: number) {
  const t = thickness / 2,
    d = depth / 2,
    b = Math.min(0.065, t * 0.48, d * 0.48)
  const section = [
    [-t, -d + b],
    [-t, d - b],
    [-t + b, d],
    [t - b, d],
    [t, d - b],
    [t, -d + b],
    [t - b, -d],
    [-t + b, -d],
  ] as const
  const positions: number[] = [],
    indices: number[] = []
  for (let i = 0; i <= 36; i++) {
    const a = (i * Math.PI) / 36
    section.forEach(([r, z], j) => {
      positions.push((radius + r) * Math.cos(a), (radius + r) * Math.sin(a), z)
      if (i === 0) return
      const n = (i - 1) * 8 + j,
        m = (i - 1) * 8 + ((j + 1) % 8)
      indices.push(n, m, n + 8, m, m + 8, n + 8)
    })
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  g.setIndex(indices)
  g.computeVertexNormals()
  return g
}

// 竖向拉伸的圆角外壳，边缘倒角在斜视时形成连续高光。
function shell(w: number, h: number, d: number, r: number) {
  const p: number[] = [],
    idx: number[] = []
  const half = w / 2,
    deep = d / 2,
    bevel = Math.min(0.12, r * 0.46, h * 0.22)
  for (const [y, inset] of [
    [-h / 2, bevel],
    [-h / 2 + bevel, 0],
    [h / 2 - bevel, 0],
    [h / 2, bevel],
  ] as const) {
    for (let j = 0; j < 4; j++)
      for (let k = 0; k <= 4; k++) {
        const a = ((j + k / 4) * Math.PI) / 2
        p.push(
          (j === 0 || j === 3 ? 1 : -1) * (half - r) + (r - inset) * Math.cos(a),
          y,
          (j < 2 ? 1 : -1) * (deep - r) + (r - inset) * Math.sin(a),
        )
      }
  }
  for (let j = 0; j < 3; j++)
    for (let i = 0; i < 20; i++) {
      const a = j * 20 + i,
        b = j * 20 + ((i + 1) % 20)
      idx.push(a, a + 20, b, b, a + 20, b + 20)
    }
  for (let i = 1; i < 19; i++) idx.push(0, i, i + 1, 60, 61 + i, 60 + i)
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(p, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

// 按相机视线计算天空和邻楼的反光。使用顶点色区分蓝玻璃、灯带和拉丝金属。
function alloy() {
  return new T.ShaderMaterial({
    vertexColors: true,
    side: T.DoubleSide,
    fog: true,
    uniforms: T.UniformsUtils.clone(T.UniformsLib.fog),
    vertexShader: `
   varying vec3 surface,eye,n,local;
   #include <fog_pars_vertex>
   void main(){
    vec4 mvPosition=modelViewMatrix*vec4(position,1.);
    eye=-mvPosition.xyz; surface=color; local=position;
    n=normalMatrix*normal;
    gl_Position=projectionMatrix*mvPosition;
    #include <fog_vertex>
   }`,
    fragmentShader: `
   varying vec3 surface,eye,n,local;
   #include <fog_pars_fragment>
   void main(){
     vec3 N=normalize(n),V=normalize(eye);
     if(dot(N,V)<0.)N=-N;
     vec3 R=reflect(-V,N);
     float rim=pow(1.-max(0.,dot(N,V)),3.);
     float sky=smoothstep(-.52,.7,R.y);
     float shine=pow(max(dot(R,normalize(vec3(-.42,.55,.67))),0.),20.);
     float glass=step(surface.r*2.1+.065,surface.b);
     float light=step(.64,surface.g)*step(.89,surface.b)*step(surface.r,.4);
     float stripe=sin(10.*R.x+3.*R.y+R.z);
     vec3 reflected=mix(vec3(.09,.16,.27),vec3(.58,.84,1.),sky);
     reflected+=vec3(.38,.41,.43)*smoothstep(.78,.99,stripe);
     vec3 c=surface*(.46+.46*max(0.,dot(N,normalize(vec3(-.45,.75,.42))))+.19*sky);
     c+=reflected*(.08+.27*rim)+shine*.44;
     c=mix(c,surface*(.27+.68*sky)+reflected*(.11+rim*.27)+.1*shine,glass);
     // 楼层横梁、交错开灯的窗格和压边反射共用塔楼材质。
     if(glass>.5 && abs(local.x)>7. && light<.5 && abs(N.y)<.25){
       vec2 panel=vec2(abs(N.z)>.7?local.x:local.z,local.y)*vec2(2.45,1.27);
       vec2 f=fract(panel);
       float frame=smoothstep(.04,.075,f.y)*smoothstep(.02,.06,f.x);
       float lit=step(.83,fract(sin(dot(floor(panel),vec2(15.1,71.8)))*589.3));
       c=mix(c*.39,c+vec3(.59,.35,.095)*lit*.6,frame);
       c+=vec3(.18,.28,.34)*smoothstep(.95,1.,f.y);
     }
     float occlusion=smoothstep(-3.8,1.5,local.y);
     c*=.55+.45*occlusion;
     c=mix(c,vec3(.35,1.,1.),light);
     gl_FragColor=vec4(c,1.);
     #include <colorspace_fragment>
     #include <fog_fragment>
   }`,
  })
}
const porcelain = 0xe1eef8,
  chrome = 0x91abc5,
  steel = 0x364969,
  ink = 0x122744,
  glass = 0x15528b,
  ice = 0x40eaff,
  brass = 0xe4943c
export function urbanKit() {
  const material = alloy()
  const cube = new T.BoxGeometry(),
    pole = new T.CylinderGeometry(1, 1, 1, 12)
  const dome = new T.SphereGeometry(1, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2)
  const trim = shell(6.4, 0.32, 7.8, 1.23),
    hull = shell(6, 1, 7.45, 1.08)
  const window = shell(0.26, 1, 1.51, 0.12),
    rib = shell(0.39, 1, 0.34, 0.12)
  const outer = vault(5.4, 0.64, 1.38),
    inner = vault(4.98, 0.21, 1.22),
    neon = vault(5.36, 0.14, 0.065)
  const collar = shell(1.06, 0.85, 1.86, 0.17)
  const key = shell(1.38, 0.81, 2.35, 0.21)
  const spire = new T.CylinderGeometry(0.045, 0.17, 2.6, 10)
  const fin = new T.CylinderGeometry(0.25, 0.39, 1, 10)
  const caps = new T.SphereGeometry(1, 10, 6)
  function section(style: number) {
    const parts: Placements = new Map()
    const obj = new T.Object3D()
    function place(
      g: T.BufferGeometry,
      tint: number,
      x: number,
      y: number,
      z: number,
      w = 1,
      h = 1,
      d = 1,
      roll = 0,
      yaw = 0,
    ) {
      obj.position.set(x, y, z)
      obj.scale.set(w, h, d)
      obj.rotation.set(0, yaw, roll, 'YXZ')
      obj.updateMatrix()
      if (!parts.has(g)) parts.set(g, [])
      parts.get(g)!.push({ matrix: obj.matrix.clone(), color: new T.Color(tint) })
    }
    const bridge = style === 2
    if (!bridge) {
      place(outer, porcelain, 0, -0.84, 0)
      for (const side of [-1, 1]) {
        for (let i = 1; i < 6; i++) {
          const a = side * (0.11 + 0.061 * i)
          place(
            cube,
            i % 2 ? brass : steel,
            5.53 * Math.sin(a),
            5.53 * Math.cos(a) - 0.84,
            0.711,
            0.17,
            0.113,
            0.05,
            -a,
          )
        }
      }
      place(inner, steel, 0, -0.84, 0)
      place(neon, ice, 0, -0.84, 0.707)
      place(neon, ice, 0, -0.84, 0, 0.91, 0.91, 18)
      for (const j of [-2, -1, 0, 1, 2]) {
        const a = j * 0.53
        place(
          j === 0 ? key : collar,
          chrome,
          5.32 * Math.sin(a),
          5.32 * Math.cos(a) - 0.84,
          0,
          1,
          1,
          1,
          -a,
        )
        place(
          cube,
          steel,
          5.32 * Math.sin(a),
          5.32 * Math.cos(a) - 0.84,
          j === 0 ? 1.18 : 0.94,
          0.7,
          0.32,
          0.045,
          -a,
        )
        place(
          cube,
          ice,
          5.32 * Math.sin(a),
          5.32 * Math.cos(a) - 0.84,
          j === 0 ? 1.21 : 0.97,
          0.5,
          0.095,
          0.025,
          -a,
        )
      }
    } else {
      place(cube, steel, 0, 4.1, 0, 17.5, 1.07, 2.54)
      for (const y of [3.5, 4.7]) place(cube, porcelain, 0, y, 0, 17.7, 0.22, 2.88)
      for (let j = -6; j <= 6; j++) {
        place(cube, glass, j * 1.19, 4.1, 1.28, 1.08, 0.86, 0.08)
        place(cube, ice, j * 1.19, 3.86, 1.33, 0.96, 0.057, 0.03)
      }
      for (const z of [-1, 1]) place(cube, ice, 0, 3.36, z, 12, 0.06, 0.14)
    }
    for (const s of [-1, 1]) {
      if (!bridge) {
        place(cube, porcelain, s * 5.4, -2, 0, 0.64, 2.37, 1.38)
        place(cube, steel, s * 4.98, -2, 0, 0.21, 2.37, 1.22)
        place(cube, ice, s * 5.36, -2, 0.71, 0.14, 2.35, 0.06)
        place(collar, steel, s * 5.28, -0.85, 0)
        place(collar, chrome, s * 5.27, -2.78, 0, 1, 0.75)
        for (const z of [-0.4, 0.4]) place(pole, brass, s * 5.82, -1.94, z, 0.105, 2.29, 0.105)
      }
      const kind = (style + (s > 0 ? 1 : 0)) % 3
      const x = s * (10.57 + kind * 0.44),
        top = [5.3, 10.8, 7.2][kind]!,
        height = top + 6
      const accent = kind === 1 ? brass : chrome
      place(hull, kind === 2 ? steel : porcelain, x, top - height / 2, 0, 1, height)
      for (const y of [-3.3, top - 0.54, top + 0.01]) {
        place(trim, chrome, x, y, 0)
        place(trim, ink, x, y - 0.2, 0, 0.98, 0.32, 0.98)
      }
      for (const j of [-1, 0, 1]) {
        const z = j * 1.84
        place(window, ink, x - s * 3, top - height / 2, z, 1, height - 2)
        place(window, glass, x - s * 3.055, top - height / 2, z, 1, height - 2.3, 0.89)
        place(cube, 0x86d6f5, x - s * 3.193, top - height / 2, z - 0.48, 0.014, height - 3, 0.061)
        if (kind === 2)
          for (let k = 0; k < 6; k++)
            place(cube, chrome, x - s * 3.2, k * 1.54 - 2, z, 0.09, 0.084, 1.55)
        place(
          window,
          glass,
          x + j * 1.3,
          top - height / 2,
          3.72,
          1,
          height - 1.9,
          0.74,
          0,
          Math.PI / 2,
        )
      }
      for (const sign of [-1, 1]) {
        place(rib, accent, x - 2.84 * s, top - height / 2, sign * 2.97, 1, height - 0.6)
        place(rib, accent, x + sign * 2.17, top - height / 2, 3.65, 1, height - 0.68)
        place(cube, ice, x - 3.05 * s, top - height / 2, sign * 2.97, 0.04, height - 1.3, 0.075)
      }
      if (kind === 0) {
        place(dome, chrome, x, top + 0.12, 0, 2.95, 2.33, 3.5)
        place(pole, steel, x, top + 2.26, 0, 0.58, 0.32, 0.58)
        place(spire, chrome, x, top + 3.68, 0)
        place(caps, ice, x, top + 5, 0, 0.115, 0.115, 0.115)
      } else {
        place(hull, chrome, x, top + 0.54, 0, 0.78, 1.04, 0.79)
        for (let j = -2; j <= 2; j++)
          place(fin, porcelain, x + j * 0.85, top + 1.23, 0, 1, 0.96 + 0.55 * (2 - Math.abs(j)), 1)
      }
      // 楼间观景台，底部收口与金属压边。
      place(trim, porcelain, 6.28 * s, -2.69, 0, 0.41, 1, 1.52)
      place(trim, steel, 6.28 * s, -2.94, 0, 0.37, 0.66, 1.5)
      place(trim, ice, 6.28 * s, -2.86, 0, 0.405, 0.22, 1.514)
      if (style === 1) {
        place(trim, porcelain, s * 6.9, 2.26, 0, 0.67, 1.56, 0.85)
        place(trim, steel, s * 6.9, 1.95, 0, 0.61, 0.62, 0.81)
      }
    }
    return new T.Mesh(packScenery(parts), material)
  }
  return [section(0), section(1), section(2)]
}

// 小叶簇共享一张带透明孔隙的纹理。裁切后直接写深度，枝叶相交时无需排序。
export function foliage() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const ctx = canvas.getContext('2d')!
  for (let j = 0; j < 55; j++) {
    const angle = j * 2.4,
      r = 47 * Math.sqrt(j / 55)
    ctx.save()
    ctx.translate(64 + Math.cos(angle) * r, 64 + Math.sin(angle) * r)
    ctx.rotate(angle + 0.61 * Math.cos(j * 31))
    ctx.fillStyle = ['#99ce42', '#83c835', '#b2dd46', '#488d32', '#66ad3c'][j % 5]!
    ctx.beginPath()
    ctx.moveTo(-13, 0)
    ctx.bezierCurveTo(-5, -12, 8, -6, 15, 0)
    ctx.bezierCurveTo(7, 5, -6, 12, -13, 0)
    ctx.fill()
    ctx.fillStyle = '#ffffff47'
    ctx.beginPath()
    ctx.moveTo(-13, 0)
    ctx.quadraticCurveTo(-3, -9, 15, 0)
    ctx.fill()
    ctx.restore()
  }
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  const material = new T.MeshBasicMaterial({ map, alphaTest: 0.44, side: T.DoubleSide })
  const patch = new T.PlaneGeometry(1, 1)
  return () => {
    const matrices: T.Matrix4[] = [],
      colors: T.Color[] = []
    const obj = new T.Object3D()
    return {
      add(x: number, y: number, z: number, size: number, yaw: number, shade: number) {
        obj.position.set(x, y, z)
        obj.scale.setScalar(size)
        obj.rotation.set(0.35 * Math.cos(yaw), yaw, 2.4 * matrices.length, 'YXZ')
        obj.updateMatrix()
        matrices.push(obj.matrix.clone())
        colors.push(new T.Color(shade, shade, shade))
      },
      finish() {
        const mesh = new T.InstancedMesh(patch, material, matrices.length)
        matrices.forEach((m, i) => {
          mesh.setMatrixAt(i, m)
          mesh.setColorAt(i, colors[i]!)
        })
        return mesh
      },
    }
  }
}
