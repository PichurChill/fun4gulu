import * as T from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

// 一张循环楼层图集。玻璃渐变、反光、窗框和窗台投影在初始化时绘制一次。
export function facadeAtlas() {
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = 256
  const ctx = canvas.getContext('2d')!
  const walls = ['#298bc1', '#f68653', '#16bca5', '#796cd5']
  walls.forEach((wall, i) => {
    ctx.save()
    ctx.translate(i * 256, 0)
    ctx.fillStyle = wall
    ctx.fillRect(0, 0, 256, 256)
    for (let row = 0; row < 4; row++) {
      ctx.fillStyle = '#122d5836'
      ctx.fillRect(0, 0, 256, 7)
      ctx.fillStyle = '#ffffff6b'
      ctx.fillRect(0, 60, 256, 4)
      const count = i % 2 ? 3 : 4
      for (let j = 0; j < count; j++) {
        const w = Math.floor(220 / count) - 10
        const x = 23 + Math.floor((j * 220) / count)
        const lit = (row * 3 + j + i) % 7 === 0
        ctx.fillStyle = '#20355b66'
        ctx.fillRect(x - 3, 14, w + 6, 43)
        ctx.fillStyle = '#fff4d8'
        ctx.fillRect(x - 3, 10, w + 6, 42)
        ctx.fillStyle = '#24476d'
        ctx.fillRect(x, 13, w, 36)
        const glass = ctx.createLinearGradient(0, 14, 0, 48)
        glass.addColorStop(0, lit ? '#ffac39' : '#2168a4')
        glass.addColorStop(1, lit ? '#fff4a6' : '#80e2ff')
        ctx.fillStyle = glass
        ctx.fillRect(x + 2, 16, w - 4, 32)
        ctx.fillStyle = '#ffffff54'
        ctx.beginPath()
        ctx.moveTo(x + 3, 42)
        ctx.lineTo(x + w * 0.47, 16)
        ctx.lineTo(x + w * 0.71, 16)
        ctx.lineTo(x + 12, 47)
        ctx.lineTo(x + 3, 47)
        ctx.fill()
        ctx.fillStyle = '#d7faff'
        ctx.fillRect(x + w * 0.51, 14, 2, 35)
        ctx.fillRect(x - 5, 49, w + 10, 4)
      }
      ctx.translate(0, 64)
    }
    ctx.restore()
  })
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.wrapT = T.RepeatWrapping
  map.anisotropy = 2
  return new T.MeshLambertMaterial({ map, vertexColors: true })
}
export function towers(block: T.Group, mat: T.Material) {
  const parts: T.BufferGeometry[] = []
  return {
    add(x: number, z: number, h: number, style: number, floors: number) {
      const geo = new T.BoxGeometry(3.04, h, 3.38)
      const uv = geo.getAttribute('uv'),
        pos = geo.getAttribute('position')
      const tones: number[] = []
      for (let i = 0; i < uv.count; i++) {
        uv.setXY(i, (style + 0.008 + 0.984 * uv.getX(i)) / 4, (uv.getY(i) * floors) / 4)
        const top = pos.getY(i) > 0
        tones.push(top ? 1 : 0.48, top ? 1 : 0.63, top ? 1 : 0.79)
      }
      geo.setAttribute('color', new T.Float32BufferAttribute(tones, 3))
      parts.push(geo.translate(x, h / 2, z))
    },
    finish() {
      const mesh = new T.Mesh(mergeGeometries(parts), mat)
      block.add(mesh)
      return mesh
    },
  }
}
