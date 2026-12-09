// An original optical-matte effect, not TV footage. The flat bundle and shoulder-high
// streaks reference Tsuburaya's Tiga special-move still (m-78.jp/character/tiga/).
import * as THREE from 'three'

export const RAY_TRAVEL = 0.14

/** One two-triangle exposure: its long axis follows the actors and its narrow axis
 * faces the viewer. A side cut must not turn a traditional ray into a solid tube. */
export class OpticalRay {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>
  private readonly dir = new THREE.Vector3()
  private readonly side = new THREE.Vector3()
  private readonly sight = new THREE.Vector3()
  private readonly arm = new THREE.Vector3()
  private readonly normal = new THREE.Vector3()
  private readonly basis = new THREE.Matrix4()

  constructor() {
    const material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
      blending: THREE.NormalBlending, toneMapped: false,
      uniforms: {
        uTint: { value: new THREE.Color(0x9ce6ff) }, uAge: { value: 0 },
        uReach: { value: 0 }, uGain: { value: 0 }, uArmSheet: { value: 0 }, uSolgent: { value: 0 },
      },
      vertexShader: `
        varying vec2 vUV;
        void main() {
          vUV = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        varying vec2 vUV;
        uniform vec3 uTint;
        uniform float uAge, uReach, uGain, uArmSheet, uSolgent;
        float hash(float x) { return fract(sin(x * 127.1 + 15.7) * 43758.5453); }
        void main() {
          float dist = vUV.x * uReach;
          float drive = dist - uAge * 22.0;
          float width = mix(0.79, 1.0, smoothstep(0.0, 3.1, dist));
          float y = (vUV.y * 2.0 - 1.0) / width;
          float aa = max(fwidth(y), 0.007);
          float a = abs(y);
          // Tiga is optical matte: closely spaced, dry silver-white scratches
          // with tiny discontinuities, not thick parallel white neon tubes.
          float filament = (y + 0.005 * sin(drive * 4.3 + y * 8.0)) * mix(8.0, 16.0, uArmSheet);
          float lane = floor(filament);
          float offset = (hash(lane + 14.0) - 0.5) * 0.46;
          float lineDistance = abs(fract(filament) - 0.5 - offset);
          float strand = 1.0 - smoothstep(0.06, 0.18, lineDistance);
          strand = mix(strand, 0.37, smoothstep(0.24, 0.73, fwidth(filament)));
          float grain = hash(lane * 29.0 + floor(drive * 5.6 + hash(lane) * 4.0));
          strand *= mix(0.61, 1.0, step(0.29, grain));
          float grit = smoothstep(0.82, 0.99, grain)
                     * (1.0 - smoothstep(0.08, 0.22, abs(fract(drive * 5.6) - 0.5)))
                     * (1.0 - smoothstep(0.50, 0.87, a));
          float serrate = mix(0.022, 0.008, uArmSheet) * sin(drive * 7.4)
                          + 0.007 * sin(drive * 24.0 + 2.0 * y);
          // The saturated ray has a slightly surging white/blue interface,
          // rather than a hard, mechanically constant inner stripe.
          float wave = dist * 2.1 - uAge * 13.0;
          float surge = (1.0 - uArmSheet) * (0.035 * sin(wave) + 0.018 * sin(2.3 * wave + 4.0 * y));
          float core = 1.0 - smoothstep(0.15 + surge, 0.23 + surge + aa, a);
          float casing = 1.0 - smoothstep(0.49 + serrate, 0.53 + serrate + aa, a);
          float rim = (1.0 - smoothstep(0.49, 0.82, a)) * (1.0 - casing) * mix(0.35, 0.15, uArmSheet);
          float longA = 1.0 - smoothstep(0.010, 0.015 + aa, abs(y + 0.29 + 0.016 * sin(drive * 0.93)));
          float longB = 1.0 - smoothstep(0.009, 0.013 + aa, abs(y - 0.09 - 0.014 * sin(0.61 * drive)));
          float longC = 1.0 - smoothstep(0.007, 0.012 + aa, abs(y - 0.35 + 0.011 * sin(1.10 * drive)));
          float accents = uArmSheet * max(
            longA * smoothstep(0.14, 0.24, fract(drive * 0.52 + 0.10)),
            max(longB * smoothstep(0.26, 0.39, fract(drive * 0.39 + 0.66)),
                longC * smoothstep(0.35, 0.47, fract(drive * 0.63 + 0.40)))
          ) * (1.0 - smoothstep(0.06, 0.18, aa));
          float hotRoot = uArmSheet * (1.0 - smoothstep(0.0, 0.73, dist))
                          * (1.0 - smoothstep(0.36, 0.56, a));
          vec3 lineWhite = vec3(1.0, 1.0, 0.995);
          vec3 silver = mix(uTint * 0.68, uTint, 1.0 - uArmSheet);
          float white = mix(core * 0.86 + strand * 0.35, core * 0.67 + strand * 0.63, uArmSheet);
          vec3 col = mix(silver, lineWhite, min(1.0, white + grit * 0.35));
          col = mix(col, lineWhite, max(accents, hotRoot));
          float body = casing * mix(0.92, 0.47 + 0.44 * strand, uArmSheet);
          body = max(body, max(accents, hotRoot) * 0.97);
          float remaining = (1.0 - vUV.x) * uReach;
          float tip = min(uReach * 0.29, 0.20 + 0.83 * a * a + 0.12 * (1.0 - strand));
          float edgeMask = smoothstep(0.0, max(0.01, tip), remaining);
          float alpha = min(0.97, body + rim + grit * 0.30) * edgeMask;
          if (uSolgent > 0.5) {
            float flow = dist * 1.87 - uAge * 19.0;
            float drift = 0.10 * sin(flow) + 0.045 * sin(flow * 1.77 + y * 4.0);
            float r = abs(y + drift);
            float jag = 0.06 * sin(flow * 2.43 + y * 7.0);
            float inner = 1.0 - smoothstep(0.18, 0.32 + aa + jag, r);
            float glow = 1.0 - smoothstep(0.16, 0.94 + jag, r);
            float wire = 1.0 - smoothstep(0.025, 0.07 + aa, abs(r - 0.42 - 0.08 * sin(flow * 1.6 + y)));
            vec3 cyan = mix(uTint, vec3(0.005, 0.7, 1.0), glow * 0.83);
            col = mix(cyan, vec3(0.96, 1.0, 1.0), clamp(inner * 0.97 + wire * 0.48, 0.0, 1.0));
            alpha = max(inner * 0.98, glow * (0.60 + 0.14 * wire)) * edgeMask;
          }
          gl_FragColor = vec4(col, alpha * uGain);
          #include <colorspace_fragment>
        }`,
    })
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material)
    this.mesh.name = 'Optical ray · forearm light sheet'
  }

  tint(hex: number, zeperion: boolean, solgent = false) {
    this.mesh.material.uniforms.uTint!.value.setHex(hex)
    this.mesh.material.uniforms.uArmSheet!.value = zeperion ? 1 : 0
    this.mesh.material.uniforms.uSolgent!.value = solgent ? 1 : 0
  }

  set(from: THREE.Vector3, to: THREE.Vector3, forearm: [THREE.Vector3, THREE.Vector3],
    eye: THREE.Vector3, age: number, fade: number, superRay: boolean, clash: boolean) {
    const reach = this.dir.subVectors(to, from).length()
    this.mesh.visible = reach > 0.001 && fade > 0
    if (!this.mesh.visible) return
    this.dir.divideScalar(reach)
    this.sight.subVectors(eye, from)
    this.side.crossVectors(this.sight, this.dir)
    if (this.side.lengthSq() < 1e-8) {
      this.side.set(0, Math.abs(this.dir.y) < 0.9 ? 1 : 0, Math.abs(this.dir.y) < 0.9 ? 0 : 1)
      this.side.addScaledVector(this.dir, -this.side.dot(this.dir))
    }
    this.side.normalize()
    this.normal.crossVectors(this.dir, this.side)
    this.mesh.quaternion.setFromRotationMatrix(this.basis.makeBasis(this.dir, this.side, this.normal))
    this.mesh.position.copy(from).lerp(to, 0.5)
    const span = Math.abs(this.arm.subVectors(forearm[1], forearm[0]).dot(this.side))
    // A forehead-origin move has no forearm span; its core stays pencil-thin.
    const extent = this.arm.lengthSq() < 1e-8 ? 0.75 : THREE.MathUtils.clamp(span, 0.95, 2.7)
    this.mesh.scale.set(reach, extent * (superRay ? 1.92 : 1.66) * (clash ? 0.85 : 1), 1)
    const uniforms = this.mesh.material.uniforms
    uniforms.uReach!.value = reach
    uniforms.uAge!.value = age
    uniforms.uGain!.value = fade
  }

  dispose() {
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}
