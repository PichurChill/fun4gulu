import * as T from 'three'

// 周期噪声烘焙一次。云层、波纹、焦散都使用同一纹理和硬件 mipmap。
export function weatherMap() {
  const size = 256
  const pixels = new Uint8Array(size * size * 4)
  const fade = (x: number) => x * x * (3 - 2 * x)
  let seed = 127
  for (let k = 0; k < 4; k++) {
    const n = 8 << k
    const grid = Float32Array.from(
      { length: n * n },
      () => (seed = (seed * 16807) % 2147483647) / 2147483647,
    )
    const at = (x: number, y: number) => grid[(y % n) * n + (x % n)]!
    for (let j = 0; j < size; j++)
      for (let i = 0; i < size; i++) {
        const x = (i * n) / size,
          y = (j * n) / size,
          a = Math.floor(x),
          b = Math.floor(y),
          t = fade(x - a)
        pixels[(j * size + i) * 4 + k] = Math.round(
          255 *
            T.MathUtils.lerp(
              T.MathUtils.lerp(at(a, b), at(a + 1, b), t),
              T.MathUtils.lerp(at(a, b + 1), at(a + 1, b + 1), t),
              fade(y - b),
            ),
        )
      }
  }
  const tex = new T.DataTexture(pixels, size, size)
  tex.wrapS = tex.wrapT = T.RepeatWrapping
  tex.magFilter = T.LinearFilter
  tex.minFilter = T.LinearMipmapLinearFilter
  tex.generateMipmaps = true
  tex.needsUpdate = true
  return tex
}

export function skyDome(scene: T.Scene, map: T.Texture) {
  const uniforms = {
    weather: { value: map },
    time: { value: 0 },
    mode: { value: 0 },
    dusk: { value: 0 },
  }
  const dome = new T.Mesh(
    new T.PlaneGeometry(2, 2),
    new T.ShaderMaterial({
      uniforms,
      depthWrite: false,
      depthTest: false,
      vertexShader: `varying vec2 p;
    void main(){p=position.xy/vec2(projectionMatrix[0][0],projectionMatrix[1][1]);gl_Position=vec4(position.xy,1.,1.);}`,
      fragmentShader: `
    varying vec2 p;
    uniform sampler2D weather;
    uniform float time,dusk;
    uniform int mode;
    float field(vec2 q){return dot(texture2D(weather,q),vec4(.51,.27,.15,.07));}
    vec3 sky(){
      float h=smoothstep(-.095,.41,p.y);
      vec3 c=mix(vec3(.82,.962,1.),vec3(.001,.21,.68),pow(h,.57));
      c=mix(c,mix(vec3(1.,.61,.26),vec3(.19,.077,.52),h),dusk);
      vec2 sun=p-vec2(-.34,.234);
      c+=vec3(1.,.84,.48)*(.28*exp(-5.*length(sun))+.82*exp(-42.*length(sun)));
      vec2 q=vec2(p.x*.58+time*.0016,p.y*1.31);
      float f=field(q)+.14*field(3.*q)+.052*field(q*9.);
      float density=f-.735+.17*(1.-h);
      float cloud=smoothstep(-.01,.031,density)*smoothstep(-.11,.09,p.y);
      float shade=smoothstep(-.135,.094,field(q+vec2(-.01,.026))-field(q));
      vec3 vapor=mix(vec3(.38,.62,.97),vec3(1.,1.,.98),1.-shade*.83);
      vapor=mix(vapor,vec3(1.,.71,.54)-shade*.26,dusk);
      vapor+=.15*(1.-smoothstep(.02,.092,density));
      c=mix(c,vapor,cloud*.86);
      return c+vec3(.87,.71,.33)*(1.-smoothstep(.024,.026,length(sun)));
    }
    vec3 ocean(){
      float h=smoothstep(-.14,.39,p.y);
      vec2 q=vec2((p.x+.27)/(.8-p.y),p.y*.3+time*.013);
      float ray=field(q*vec2(.84,.23));
      float caustic=field(vec2(p.x,p.y*3.)+time*.012);
      return mix(vec3(.003,.067,.23),vec3(.01,.69,.8),h*h)
        +vec3(.17,.68,.65)*smoothstep(.47,.8,ray)*h
        +vec3(.43,.77,.79)*smoothstep(.57,.72,caustic)*smoothstep(.21,.37,p.y);
    }
    vec3 night(){
      vec2 q=p*vec2(.39,.71);
      float mist=field(q+vec2(.05,.33));
      vec3 c=mix(vec3(.016,.019,.14),vec3(.001,.003,.042),smoothstep(-.32,.31,p.y));
      if(mode==4){
        float cloud=smoothstep(.39,.76,mist)*exp(-3.3*abs(p.y-.34*p.x));
        return c+cloud*mix(vec3(.035,.16,.35),vec3(.31,.044,.48),field(q*2.));
      }
      float y=p.y-.13-.046*sin(p.x*8.+time*.36)-.067*sin(p.x*4.-time*.23);
      float folds=field(vec2(p.x*1.3+time*.007,.04*p.y));
      float veil=smoothstep(-.025,.01,y)*exp(-max(y,0.)*10.);
      return c+vec3(.01,.21,.34)*(1.-smoothstep(.04,.33,p.y))
        +veil*mix(vec3(.014,.89,.58),vec3(.35,.23,.91),smoothstep(.02,.13,y))*(folds+.18);
    }
    void main(){
      vec3 c=mode==2?ocean():(mode>=3?night():sky());
      gl_FragColor=vec4(c,1.);
      #include <colorspace_fragment>
    }`,
    }),
  )
  dome.frustumCulled = false
  dome.renderOrder = -100
  scene.add(dome)
  return (t: number, mode: number, dusk: number) => {
    uniforms.time.value = t
    uniforms.mode.value = mode
    uniforms.dusk.value = dusk
  }
}

// 两层不同流向的波纹，远处由 mipmap 收敛，减少高速移动时的闪烁。
export const ripples = `
uniform sampler2D weather;
uniform float clock;
vec3 waves(vec2 p){
  vec4 a=texture2D(weather,p*vec2(.031,.088)+vec2(.012,-.018)*clock);
  vec4 b=texture2D(weather,mat2(.061,.019,-.032,.16)*p+vec2(-.01,.024)*clock);
  vec2 slope=(a.rg+b.gb-1.)*.68+(a.ba+b.ar-1.)*.32;
  float sparkle=1.-smoothstep(.017,.098,length(slope-vec2(.1,.27)));
  return vec3(slope,sparkle);
}
`
