import { readFile, writeFile } from 'node:fs/promises'
import { Quaternion } from '../../ui/node_modules/three/build/three.module.js'

// Mesh2Motion Jump 2. Take bilateral sagittal rotations relative to the final standing pose.
const dir = new URL('../../ui/src/games/', import.meta.url)
const clip = JSON.parse(await readFile(new URL('ultraman/humanoidMotions.json', dir)))['jump-2']
const pitch = (track, frame) => {
  const at = (i) => new Quaternion().fromArray(track, i * 4).normalize()
  const q = at(frame).multiply(at(43).invert())
  if (q.w < 0) return 2 * Math.atan2(-q.x, -q.w)
  return 2 * Math.atan2(q.x, q.w)
}
const poses = {}
for (const [name, track] of Object.entries(clip.joints)) {
  if (!/^(hip|spineLower|spineChest|neckUpper|head|(?:Thigh|Shin|Foot|Toe)_[LR])$/.test(name)) continue
  const opposite = clip.joints[name.replace(/_([LR])$/, (_, side) => side === 'L' ? '_R' : '_L')]
  // Loaded landing, extended takeoff, airborne tuck. Radians about the model's lateral axis.
  poses[name] = [36, 0, 9].map(i => Number(((pitch(track, i) + pitch(opposite, i)) / 2).toFixed(5)))
}
await writeFile(new URL('ultraman-rope/jumpPoses.json', dir), JSON.stringify(poses, null, 2) + '\n')
