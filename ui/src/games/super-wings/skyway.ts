import type { Point } from './flight'
import { location } from './combat'
import * as T from 'three'
import { cluster } from './coast'
import { canopy } from './landscape'
import { foliage, urbanKit } from './metropolis'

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
    float panel=abs(mod(x+.04,1.64)-.82);
    if(x<3.21){
      col*=.87+.13*smoothstep(.0,.035,abs(panel-.79));
      if(tile<.52&&panel<.23){
        col=mix(col,vec3(.08,.18,.3),smoothstep(.015,.06,min(.23-panel,.52-tile)));
        if(mod(tile,.11)<.033)col+=.16;
      }
      col+=.15*pow(1.-abs(x-1.7)*.41,5.);
    }
    float shade=abs(mod(z+6.,12.)-6.);
    col*=.66+.34*smoothstep(.18,.93,shade);
    float awning=abs(mod(z+1.3+v.x*.47,12.)-6.);
    col*=1.-.26*smoothstep(1.13,4.51,x)*(1.-smoothstep(1.,3.44,awning));
    col+=vec3(.015,.095,.11)*exp(-5.*abs(x-4.31));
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
    kit = urbanKit()
  const trunk = new T.TubeGeometry(
    new T.CatmullRomCurve3([
      new T.Vector3(0, -2.54, 0),
      new T.Vector3(-0.24, -1.72, 0.04),
      new T.Vector3(0.09, -1.13, 0.12),
      new T.Vector3(0.12, -0.48, 0),
    ]),
    8,
    0.094,
    6,
  )
  const leafBatch = foliage()
  const gardens = kit.map((structure, style) => {
    const part = new T.Group()
    part.add(structure)
    const leaves = leafBatch()
    const { add, cube, cylinder, finish } = cluster(part, true)
    for (const s of [-1, 1]) {
      add(0x80bd52, s * 6.29, -2.53, 0, 2.42, 0.08, 11.46, cube)
      if (style === 1) {
        for (let j = 0; j < 13; j++) {
          const z = j * 0.44 - 2.61,
            h = 0.59 + 0.33 * Math.cos(j * 7)
          add(0x417824, 5.15 * s, 2.46, z, 0.46, 0.4, 0.49, tree, 0, j)
          for (let n = 0; n < 8; n++)
            leaves.add(
              (4.76 + 0.09 * Math.sin(n + j)) * s,
              2.55 - h * n * 0.27,
              z + 0.08 * Math.cos(n + j),
              0.66 - 0.049 * n,
              -s * 1.17 + 0.43 * Math.cos(n),
              0.88 - 0.062 * n,
            )
        }
      }
      add(0xe9f6ff, 4.91 * s, -2.81, 0, 0.16, 0.12, 12.1, cube)
      add(0x35577c, 4.91 * s, -2.94, 0, 0.15, 0.16, 12.1, cube)
      for (let n = -5; n < 6; n += 2) add(0x68f8ff, 4.81 * s, -2.95, n, 0.08, 0.11, 0.74, cube)
      for (const z of [-3.45, 3.45]) {
        const tx = 6.17 * s
        const crownY = -0.48 + 0.18 * Math.sin(z * 2 + style + s)
        add(0x427846, tx, -2.48, z, 0.91, 0.031, 0.83, cylinder)
        add(0x654735, tx, 0, z, 1, 1, 1, trunk, 0, style + s)
        add(0x6cc851, tx, crownY, z, 0.94, 0.57, 0.89, tree, 0.1, style)
        for (let j = 0; j < 54; j++) {
          const a = j * 2.4,
            u = 1 - (2 * (j + 0.5)) / 54,
            r = Math.sqrt(1 - u * u)
          leaves.add(
            tx + Math.sin(a) * r * 1.01,
            crownY + u * 0.61,
            z + Math.cos(a) * r,
            0.73 + 0.12 * Math.cos(j * 13),
            a,
            0.56 + 0.4 * u + 0.1 * Math.cos(a),
          )
        }
        for (let j = 0; j < 5; j++)
          add(
            0x419e50,
            tx + 0.54 * Math.cos(j * 2.4),
            -2.27,
            z + 0.53 * Math.sin(j * 2.4),
            0.28,
            0.47,
            0.35,
            tree,
            0.4 * j,
            j,
          )
      }
    }
    finish()
    return { part, leaves: leaves.finish() }
  })
  const districts = Array.from({ length: count }, (_, i) => {
    const source = gardens[i % gardens.length]!
    const part = source.part.clone(),
      leaves = source.leaves.clone()
    part.add(leaves)
    group.add(part)
    return { part, leaves }
  })
  return {
    group,
    draw(distance: number, aspect: number, players: Point[], width: number) {
      const dual = players.length === 2
      const x = dual ? (players[0]!.x + players[1]!.x) / 2 : players[0]!.x
      const travel = distance * 2.35
      group.scale.x = Math.min(1, aspect * 0.93)
      // 竖屏保留路面高度，压低门顶，避免只压缩横轴造成塔身和拱门过长。
      group.scale.y = 0.36 + 0.64 * group.scale.x
      group.position.y = -3.12 * (1 - group.scale.y)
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
      districts.forEach(({ part, leaves }, i) => {
        const z = 18 - T.MathUtils.euclideanModulo(18 + i * span - travel, span * count)
        part.visible = z > -63
        leaves.visible = z > -34
        part.position.set(bend(z, travel), 0, z)
        part.rotation.y = Math.atan(0.062 * 1.7 * Math.cos(0.062 * (z - travel)))
      })
    },
  }
}
