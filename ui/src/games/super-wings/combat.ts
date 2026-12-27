import type { Command } from './controls'
import type { Point } from './flight'
export const sectors = ['云城救援', '火山群岛', '珊瑚深海', '极光雪镇', '星环要塞']
export type Cue = 'shot' | 'impact' | 'bonus' | 'miss' | 'launch' | 'hit'
export function location(p: Point, i: number, dual: boolean) {
  return { x: dual ? (i ? 0.46 : -0.46) + p.x * 0.31 : p.x * 0.67, y: 0.47 + p.y * 0.31 }
}
function pilot(id: number) {
  return {
    id,
    points: 0,
    hp: 5,
    energy: 0,
    combo: 0,
    best: 0,
    shield: 0,
    boost: 0,
    cool: 0,
    cd: 0,
    gun: 0,
    lock: -1,
    held: false,
    surge: 0,
  }
}
type Enemy = Point & { base: number; hp: number; max: number; flash: number; boss: boolean }
type Shot = Point & {
  from: Point
  target: Point
  enemy?: Enemy
  age: number
  owner: number
  power: number
}
type Warning = Point & { age: number; owner: number; from: Point; duration: number }
export function mission(level: number, ids: number[], cue: (event: Cue) => void) {
  const crew = ids.map(pilot),
    dual = crew.length === 2
  const enemies: Enemy[] = [],
    shots: Shot[] = [],
    danger: Warning[] = [],
    sparks: (Point & { age: number; size: number })[] = []
  const state = {
    level,
    crew,
    enemies,
    shots,
    danger,
    sparks,
    time: 0,
    arrival: 0,
    wave: 0,
    total: level === 4 ? 3 : 4,
    kills: 0,
    result: '' as '' | 'won' | 'lost',
    step,
  }
  let next = 0,
    attack = 0,
    age = 0
  function spawn() {
    state.wave++
    age = 0
    attack = 2.5
    const boss = level === 4 && state.wave === state.total
    const count = boss ? 1 : dual ? 4 : 3
    for (let i = 0; i < count; i++) {
      const max = boss ? 88 * ids.length : 4 + level + state.wave
      const base = ((i + 0.5) / count - 0.5) * 1.72
      enemies.push({ x: base, y: -1, base, hp: max, max, flash: 0, boss })
    }
  }
  function step(dt: number, points: Point[], input: Command[]) {
    if (state.result) return
    state.time += dt
    age += dt
    for (let i = sparks.length - 1; i >= 0; i--)
      if ((sparks[i]!.age += dt) > 0.48) sparks.splice(i, 1)
    if (!enemies.length) {
      next -= dt
      if (next <= 0) {
        if (state.wave === state.total) {
          state.result = 'won'
          return
        }
        spawn()
      }
    }
    state.arrival = Math.min(1, age / 0.45)
    enemies.forEach((e, i) => {
      e.flash = Math.max(0, e.flash - dt)
      e.x =
        e.base +
        Math.sin(age * (0.85 + level * 0.12) + e.base * 5 + state.wave) * (e.boss ? 0.47 : 0.135)
      e.y =
        -0.285 +
        0.092 * Math.cos(age * 1.8 + e.base * 6) +
        (e.boss ? 0 : e.base === 0 ? -0.095 : 0.025)
      if (level === 3 && !e.boss) e.y += 0.065 * Math.sin(age * 3 + i)
    })
    const pos = points.map((p, i) => location(p, i, dual))
    crew.forEach((f, i) => {
      const p = pos[i]!,
        cmd = input[i]!
      f.cd = Math.max(0, f.cd) - dt
      f.shield -= dt
      f.cool -= dt
      f.boost -= dt
      f.surge -= dt
      f.gun += ((cmd.fire ? 1 : 0) - f.gun) * (1 - Math.exp(-dt * 14))
      if (cmd.turbo && f.cool <= 0) {
        f.boost = 0.85
        f.cool = 3.5
        cue('launch')
      }
      let best = 0.48
      f.lock = -1
      enemies.forEach((e, j) => {
        const dist = Math.abs(e.x - p.x)
        if ((dist < best || e.boss) && age > 0.35) {
          best = dist
          f.lock = j
        }
      })
      const special = cmd.special && !f.held && f.energy >= 100 && enemies.length > 0 && age > 0.35
      f.held = cmd.special
      function shoot(enemy: Enemy | undefined, power: number) {
        shots.push({
          ...p,
          from: p,
          enemy,
          target: enemy ?? { x: p.x, y: -1.15 },
          age: 0,
          owner: i,
          power,
        })
      }
      if (special) {
        f.energy = 0
        f.surge = 0.7
        cue('bonus')
        if (f.id) crew.forEach((c) => (c.shield = 4))
        enemies.forEach((e) => shoot(e, (f.id ? 5 : 10) * (e.boss ? 2 : 1)))
      } else if (cmd.fire && f.cd <= 0) {
        const e = enemies[f.lock]
        shoot(e, 1)
        f.cd = (f.gun > 0.9 ? f.cd : 0) + 0.118
        cue('shot')
      }
    })
    for (let j = shots.length - 1; j >= 0; j--) {
      const s = shots[j]!,
        e = s.enemy,
        f = crew[s.owner]!
      const u = Math.min(1, (s.age += dt) / 0.205)
      s.x = s.from.x + (s.target.x - s.from.x) * u
      s.y = s.from.y + (s.target.y - s.from.y) * u
      if (u < 1 && (!e || e.hp > 0)) continue
      shots.splice(j, 1)
      if (!e || e.hp <= 0) continue
      e.hp -= s.power
      e.flash = 0.068
      f.points += 10
      if (s.power === 1) f.energy = Math.min(100, f.energy + 6)
      sparks.push({ x: e.x, y: e.y, age: 0, size: e.hp <= 0 ? 1.4 : 0.35 })
      if (e.hp <= 0) {
        state.kills++
        f.combo++
        f.best = Math.max(f.best, f.combo)
        f.points += 100 + 25 * Math.min(8, f.combo)
        const idx = enemies.indexOf(e)
        enemies.splice(idx, 1)
        crew.forEach((c) => {
          if (c.lock === idx) c.lock = -1
          else if (c.lock > idx) c.lock--
        })
        cue('impact')
        if (!enemies.length) {
          next = 0.95
          danger.length = 0
        }
      }
    }
    if (enemies.length && (attack -= dt) <= 0) {
      const leader = enemies[0]!
      const enraged = leader.boss && leader.hp <= leader.max / 2
      attack = leader.boss ? (enraged ? 1.35 : 1.8) : 3.35 - level * 0.32
      pos.forEach((p, i) => {
        const source = enemies.reduce((best, e) =>
          Math.abs(e.x - p.x) < Math.abs(best.x - p.x) ? e : best,
        )
        danger.push({
          ...p,
          age: 0,
          owner: i,
          from: { x: source.x, y: source.y },
          duration: enraged ? 1.05 : 1.38,
        })
      })
      cue('hit')
    }
    for (let i = danger.length - 1; i >= 0; i--) {
      const d = danger[i]!,
        f = crew[d.owner]!,
        p = pos[d.owner]!
      if ((d.age += dt) < d.duration) continue
      danger.splice(i, 1)
      if (
        f.shield > 0 ||
        f.boost > 0 ||
        Math.hypot((p.x - d.x) / (dual ? 0.145 : 0.25), (p.y - d.y) / 0.21) > 1
      ) {
        f.points += 50
        continue
      }
      f.hp--
      f.combo = 0
      f.shield = 0.8
      cue('miss')
      sparks.push({ ...p, age: 0, size: 1 })
      if (!f.hp) state.result = 'lost'
    }
  }
  return state
}
export type Battle = ReturnType<typeof mission>
