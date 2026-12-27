import type { Point } from './flight'
import { location } from './combat'
import * as T from 'three'
import { cluster } from './coast'
import { canopy } from './landscape'
import { facadeAtlas, towers } from './facade'

const span = 12
const count = 9
const bend = (z: number, travel: number) =>
  1.7 * (Math.sin(0.062 * (z - travel)) - Math.sin(-0.062 * travel))

// 整条高架共用一张连续网格。曲线与门架取样同一条中心线，避免分段拼接的裂缝。
function runway() {
  const geometry = new T.PlaneGeometry(10, 108, 1, 108)
    .rotateX(-Math.PI / 2)
    .translate(0, -3.12, -42)
  const shadows = [new T.Vector3(), new T.Vector3()]
  const mat = new T.ShaderMaterial({
    uniforms: { shadowPos: { value: shadows }, distanceRun: { value: 0 } },
    vertexShader: `varying vec2 v;
   void main(){
    v=vec2(uv.x*10.-5.,position.z);
    gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
   }`,
    fragmentShader: `varying vec2 v;uniform float distanceRun;
   uniform vec3 shadowPos[2];
   float shadow(vec3 center){
     vec2 q=(v-vec2(center.x,-.12))*vec2(1.,.82);
     float body=length(q*vec2(1.75,.95));
     float wing=length((q+vec2(0.,.21))*vec2(.74,2.5));
     return center.z*(1.-smoothstep(.11,.61+center.y,min(body,wing)));
   }
   void main(){
    float x=abs(v.x),z=v.y-distanceRun;
    float tile=mod(z,3.);
    float seam=1.-smoothstep(.012,.012+fwidth(z),min(tile,3.-tile));
    float edge=abs(x-3.23);
    vec3 col=mix(vec3(.24,.39,.57),vec3(.44,.59,.72),smoothstep(.0,2.3,x));
    col+=.024*sin(22.*z)*max(0.,1.-fwidth(z)*9.);
    col*=1.-.35*seam;
    col=mix(col,vec3(.057,.13,.26),smoothstep(3.17,3.26,x));
    col=mix(col,vec3(.77,.93,1.),1.-smoothstep(.025,.06,edge));
    if(x>3.48&&x<4.61){
      col=mix(vec3(.41,.57,.71),vec3(.65,.82,.92),smoothstep(.0,.51,abs(x-4.)));
      col*=1.-.3*seam;
      if(mod(z+1.,1.)<.58&&x>4.29)col=vec3(.16,.96,1.);
    }
    if(x>4.61)col=vec3(.075,.16,.24);
    float arrow=mod(z-abs(x-1.63)*.55,1.55);
    if(mod(z,24.)<6.2&&abs(x-1.63)<1.1){
      col=mix(col,vec3(.01,.79,.61),.83);
      col=mix(col,vec3(.83,1.,.48),smoothstep(.85,.94,arrow)*(1.-smoothstep(1.31,1.42,arrow)));
    }
    if(x<.045&&tile<1.64)col=vec3(.95,.85,.38);
    float shade=abs(mod(z+6.,12.)-6.);
    col*=.71+.29*smoothstep(.18,.93,shade);
    col=mix(col,vec3(.56,.78,1.),smoothstep(4.,64.,-v.y));
    if(v.y>-3.5)col*=1.-max(shadow(shadowPos[0]),shadow(shadowPos[1]));
    gl_FragColor=vec4(col,1.);
    #include <colorspace_fragment>
   }`,
  })
  const mesh = new T.Mesh(geometry, mat)
  const xyz = geometry.getAttribute('position')
  return {
    mesh,
    shadows,
    move(travel: number) {
      mat.uniforms.distanceRun!.value = travel
      for (let i = 0; i < xyz.count; i += 2) {
        const x = bend(xyz.getZ(i), travel)
        xyz.setX(i, x - 5)
        xyz.setX(i + 1, x + 5)
      }
      xyz.needsUpdate = true
    },
  }
}

export function skyway(scene: T.Scene) {
  const group = new T.Group()
  scene.add(group)
  const horizon = new T.Group()
  group.add(horizon)
  const skyline = cluster(horizon, true)
  for (let j = -13; j <= 13; j++) {
    const h = 9 + 6 * Math.cos(j * 43.4)
    skyline.add(0x98b9d4, j * 3.5, h / 2 - 5, -73, 3.36, h, 4, skyline.cube)
    skyline.add(0xbad9ef, j * 3.5, h - 5, -73, 1.8, 1.8, 1.8)
  }
  skyline.finish()
  const road = runway()
  group.add(road.mesh)
  const tree = canopy(),
    atlas = facadeAtlas()
  const arch = new T.TorusGeometry(5.25, 0.24, 8, 36, Math.PI)
  const light = new T.TorusGeometry(5.25, 0.064, 6, 36, Math.PI)
  const districts = Array.from({ length: count }, (_, i) => {
    const part = new T.Group()
    group.add(part)
    const { add, cube, cylinder, finish } = cluster(part, true)
    const walls = towers(part, atlas)
    const portal = i % 3 !== 2
    if (portal) {
      add(0xd8f1ff, 0, -0.66, 0, 1, 1, 1, arch)
      add(0x20d9ff, 0, -0.66, 0.235, 1, 1, 1, light)
      add(0x193e72, 0, 4.48, 0, 1.64, 0.54, 0.79, cube)
      add(0x8affed, 0, 4.46, 0.405, 1.25, 0.22, 0.04, cube)
    } else {
      add(0x244871, 0, 4.12, 0, 18, 0.74, 1.7, cube)
      add(0xc7e6ef, 0, 3.82, 0, 18, 0.19, 1.93, cube)
      for (let n = -5; n <= 5; n++) add(0x4ce6ff, n * 1.25, 4.22, 0.86, 1.04, 0.21, 0.05, cube)
    }
    for (const s of [-1, 1]) {
      if (portal) {
        add(0xc8e2eb, s * 5.25, -2, 0, 0.47, 2.76, 0.52, cube)
        add(0x193e72, s * 5.25, -0.7, 0, 0.68, 0.53, 0.78, cube)
        add(0xffb228, s * 5.25, -1.3, 0.285, 0.48, 0.36, 0.08, cube)
      }
      const h = 10 + ((i * 5 + s * 3 + 12) % 9)
      const x = s * (10.94 + 0.47 * Math.sin(i * 1.56 + s))
      const w = 2.08
      walls.add(x / w, -1 / 2.7, h, (i + (s > 0 ? 2 : 0)) % 4, h)
      add(0xecfaff, x, h - 6, -1, 6.68, 0.46, 9.55, cube)
      add(0x29587c, x, h - 5.63, -1, 5.46, 0.42, 7.65, cube)
      if (i % 2 === 0) {
        add(0x92c6e8, x, h - 5.48, -1, 2.53, 1.75, 2.53)
        add(0x476ca1, x, h - 3.2, -1, 0.067, 3.1, 0.067, cylinder)
        add(0xff8955, x, h - 1.58, -1, 0.155, 0.155, 0.155)
      }
      for (const z of [-5.46, 3.47]) {
        add(0xeaf7ff, x - s * 3.16, h / 2 - 6, z, 0.45, h, 0.48, cube)
        add(0x4895c1, x - s * 3.42, h / 2 - 6, z, 0.1, h * 0.82, 0.16, cube)
      }
      if ((i + s + 1) % 3 === 0) {
        for (let k = -1; k <= 1; k++) {
          const z = k * 2.41 - 1
          add(0x174a77, x - s * 3.27, h * 0.5 - 6, z, 0.22, h - 0.74, 1.98, cube)
          add(0x69b2e4, x - s * 3.41, h * 0.5 - 6, z, 0.1, h - 1.15, 1.67, cube)
          add(0xbbebff, x - s * 3.49, h * 0.5 - 6, z - 0.56, 0.045, h - 1.15, 0.16, cube)
        }
      }
      for (let k = 0; k < h; k += 4) add(0xd1edf5, x, k - 5.28, -1, 6.55, 0.22, 9.44, cube)
      add(0x47647f, s * 6.66, -3.54, 0, 3.76, 0.74, 12.15, cube)
      add(0x88cd58, s * 6.57, -3.08, 0, 3.16, 0.16, 12.15, cube)
      add(0xe9f6ff, 4.91 * s, -2.81, 0, 0.16, 0.12, 12.1, cube)
      add(0x35577c, 4.91 * s, -2.94, 0, 0.15, 0.16, 12.1, cube)
      for (let n = -5; n < 6; n += 2) add(0x68f8ff, 4.81 * s, -2.95, n, 0.08, 0.11, 0.74, cube)
      for (const z of [-4, 3.8]) {
        const tx = 5.94 * s
        add(0x509850, tx, -2.987, z, 0.85, 0.024, 0.77, cylinder)
        add(0x764329, tx, -2.03, z, 0.125, 2, 0.125, cylinder)
        add(0x68cb65, tx, -0.83, z, 0.91, 0.93, 0.87, tree, 0.12, i)
        add(0xabdf66, tx - s * 0.33, -0.65, z + 0.44, 0.72, 0.74, 0.65, tree, 0.2, i)
      }
    }
    const faces = walls.finish()
    faces.scale.set(2.08, 1, 2.7)
    faces.position.y = -6
    finish()
    return part
  })
  return {
    group,
    draw(distance: number, aspect: number, players: Point[], width: number) {
      const dual = players.length === 2
      const x = dual ? (players[0]!.x + players[1]!.x) / 2 : players[0]!.x
      const travel = distance * 2.35
      group.scale.x = Math.min(1, aspect * 0.93)
      group.position.x = -x * 0.54 * group.scale.x
      horizon.position.x = -Math.sin(0.062 * travel) * 2.4
      road.shadows.forEach((shadow, i) => {
        if (i >= players.length) {
          shadow.z = 0
          return
        }
        const plane = location(players[i]!, i, dual)
        shadow.set(
          (plane.x * width * 0.5 - group.position.x) / group.scale.x,
          0.4 * (1 - plane.y),
          0.21 + 0.39 * plane.y,
        )
      })
      road.move(travel)
      districts.forEach((part, i) => {
        const z = 18 - T.MathUtils.euclideanModulo(18 + i * span - travel, span * count)
        part.position.set(bend(z, travel), 0, z)
        part.rotation.y = Math.atan(0.062 * 1.7 * Math.cos(0.062 * (z - travel)))
      })
    },
  }
}
