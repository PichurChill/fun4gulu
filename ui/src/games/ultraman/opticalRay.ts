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
      blending: THREE.AdditiveBlending, toneMapped: false,
      uniforms: {
        uTint: { value: new THREE.Color(0x9ce6ff) }, uAge: { value: 0 },
        uReach: { value: 0 }, uGain: { value: 0 }, uArmSheet: { value: 0 },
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
        uniform float uAge, uReach, uGain, uArmSheet;
        void main() {
          float dist = vUV.x * uReach;
          // The pattern runs along the ray. Never pulse the brightness of the entire screen.
          float p = dist * 0.85 - uAge * 12.0;
          float edge = 0.019 * sin(p) + 0.015 * sin(p * 1.73 + 0.65);
          float width = mix(0.88, 1.0, smoothstep(0.0, 0.85, dist));
          float y = ((vUV.y * 2.0 - 1.0) + edge) / width;
          float a = abs(y);
          float sheet = 1.0 - smoothstep(0.18, 0.63, a);
          float phase = y * mix(31.0, 43.0, uArmSheet) + 0.73 * sin(p * 0.67 + y * 5.0)
                        + 0.29 * sin(1.28 * p - y * 6.0);
          // Fade sub-pixel striping rather than shimmering at narrow/mobile resolutions.
          float lines = mix(0.5, 0.5 + 0.5 * cos(phase), 1.0 - smoothstep(1.0, 3.14, fwidth(phase)));
          float strands = smoothstep(0.30, 0.90, lines);
          float core = sheet * (0.38 + 0.62 * strands);
          float spill = (1.0 - smoothstep(0.19, 0.93, a)) * 0.19;
          vec3 tint = mix(uTint, vec3(0.90, 0.95, 1.0), 0.25);
          vec3 col = mix(tint, vec3(1.0, 0.995, 0.99), smoothstep(0.28, 0.97, core));
          // Optical exposure falls off *before* the contact; rounded, irregular
          // feather prevents a rectangle sliced off diagonally across the monster.
          float remaining = (1.0 - vUV.x) * uReach;
          float tip = min(uReach * 0.3, 0.32 + 0.97 * a * a + 0.15 * (1.0 - strands));
          float edgeMask = smoothstep(0.0, max(0.01, tip), remaining);
          gl_FragColor = vec4(col, (core + spill * (1.0 - core)) * edgeMask * uGain);
          #include <colorspace_fragment>
        }`,
    })
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material)
    this.mesh.name = 'Optical ray · forearm light sheet'
  }

  tint(hex: number, zeperion: boolean) {
    this.mesh.material.uniforms.uTint!.value.setHex(hex)
    this.mesh.material.uniforms.uArmSheet!.value = zeperion ? 1 : 0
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
