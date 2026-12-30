// ASCII Pond's koi for the Claude app's backdrop: the same body, saddles and character cells as the
// extension's pond.js, written in the app's own shader language. Koi shape after ASCII Koi by pursurer (MIT).
import {
  abs, buffer, cos, floor, fract, int, max, min, mix, picture, pointers, pow, shader, sin, size, smoothstep, sqrt, table, time, unsigned, vec2, vec4,
} from 'claude-code/shader'

const CW = 10
const CH = 13
const KOI = 6

// each koi: how wide and how tall its round is, how fast, and where it starts
const ROUND = table([
  [0.4, 0.34, 0.06, 0.3], [0.31, 0.39, -0.052, 2.2], [0.44, 0.28, 0.047, 3.9],
  [0.25, 0.36, -0.066, 5.2], [0.37, 0.42, 0.055, 1.4], [0.46, 0.4, -0.043, 4.4],
])
// length, how lopsided the round is, and what its markings are: the first saddle's place and the second's
const BODY = table([
  [196, 1.2, 0.31, 0.56], [172, 2.6, 0.29, 0.6], [208, 0.4, 0.34, 0.6],
  [164, 3.3, 0.3, 0.53], [186, 4.1, 0.33, 0.61], [178, 5.4, 0.28, 0.55],
])
const RED = table([[232, 106, 66], [214, 58, 36], [230, 164, 52], [238, 132, 128], [232, 106, 66], [214, 58, 36]])
// lily pads: across, down (as parts of the window), radius in cells, where the notch points
const PADS = table([[0.075, 0.2, 9.5, 0.6], [0.93, 0.83, 10.5, 3.9], [0.9, 0.13, 6, 2.4]])

// characters, four dots across and seven down, one bit each: . : - = + * # / \ | ~ and an eye
const FACE = table([
  0x0600000, 0x0060600, 0x000f000, 0x00f0f00, 0x0027200, 0x0096900, 0x09f9f90, 0x0112448, 0x0884221, 0x2222222, 0x005a000, 0x006ff60,
], 'int')

const hash = (x: number, y: number) => {
  let h = int(int(x) * int(668265263) + int(y) * int(374761393))
  h = int((h ^ (h >>> 13)) * int(1274126177))
  return unsigned(int((h ^ (h >>> 16)) & int(65535))) / 65535
}
const noise = (x: number, y: number) => {
  const i = floor(x), j = floor(y), u = smoothstep(0, 1, x - i), v = smoothstep(0, 1, y - j)
  return mix(mix(hash(i, j), hash(i + 1, j), u), mix(hash(i, j + 1), hash(i + 1, j + 1), u), v)
}

// What one cell shows: its ground (and whether a tile lies there), or its character's ink (and which one).
const cell = (col: number, row: number, wantInk: boolean) => {
  const wide = size.x, tall = size.y
  const cx = (col + 0.5) * CW, cy = (row + 0.5) * CH

  let r = 14, g = 42, b = 50 // the water
  let tile = 0, tr = 0, tg = 0, tb = 0 // the cell's tile
  let face = -1, ink = 0, ir = 235, ig = 230, ib = 220 // and its character
  let shade = 0

  // the water's own marks: long low wavelets sliding by
  const wave = noise((cx + time * 9) / 78, cy / 11 + 0.4 * sin(cx / 90 + time * 0.4))
  if (wave > 0.78) {
    face = wave > 0.9 ? 10 : 2
    ink = 0.09 + (wave - 0.78) * 0.7
  }

  for (let i = 0; i < KOI; i++) {
    const w = ROUND.at(i), f = BODY.at(i)
    const long = f.x * 1.22 * min(1, 0.62 + wide / 3800)
    const a = time * w.z + w.w
    const rx = wide * w.x, ry = tall * w.y
    // the round: an ellipse with a slow sway, its first and second changes giving the heading and the bend
    const kx = wide * 0.5 + rx * cos(a), ky = tall * 0.5 + ry * sin(a + 0.25 * sin(a * 2 + f.y))
    const warp = 1 + 0.5 * cos(a * 2 + f.y)
    let hx = -rx * sin(a) * w.z, hy = ry * cos(a + 0.25 * sin(a * 2 + f.y)) * warp * w.z
    const speed = sqrt(hx * hx + hy * hy) + 0.001
    hx = hx / speed
    hy = hy / speed
    const bend = (hx * -ry * sin(a) - hy * -rx * cos(a)) * w.z * w.z / (speed * speed)

    // one koi and its shadow, which lies a little down and to the right
    for (let k = 0; k < 2; k++) {
      const ox = cx - kx - (k > 0 ? 17 : 0), oy = cy - ky - (k > 0 ? 21 : 0)
      const s = 0.42 - (ox * hx + oy * hy) / long
      if (s > -0.05 && s < 1.03) {
        const back = max(0, s - 0.12)
        const wag = 0.062 * sin(s * 6.5 - time * 3.1 + f.y * 3) * back * (1 + s)
        const v = (oy * hx - ox * hy) / long - 0.5 * bend * long * (s - 0.42) * (s - 0.42) - wag
        const side = abs(v)
        // half the body's width, then the tail's
        const body = s < 0.1 ? 0.118 * pow(max(0, sin(max(0, s) * 15.708)), 0.6)
          : 0.03 + 0.108 * (1 - smoothstep(0.24, 0.76, s))
        const tail = s > 0.72 ? 0.028 + 0.185 * pow(smoothstep(0.72, 1, s), 0.85) : 0
        const onBody = s >= 0 && s < 0.76 && side < body
        const onTail = s > 0.7 && s < 0.87 + 0.13 * side / max(tail, 0.01) && side < tail
        // the fins lean back from the body's edge
        const da = s - 0.2, db = side - 0.095, l1 = da * 0.62 + db * 0.78 - 0.07, q1 = db * 0.62 - da * 0.78
        const dc = s - 0.47, dd = side - 0.08, l2 = dc * 0.73 + dd * 0.68 - 0.038, q2 = dd * 0.73 - dc * 0.68
        const onFin = l1 * l1 / 0.0064 + q1 * q1 / 0.0021 < 1 || l2 * l2 / 0.0021 + q2 * q2 / 0.0006 < 1
        if (k > 0) {
          if (onBody || onTail) shade = 0.5
        } else if (onBody) {
          const across = side / max(body, 0.01)
          // saddles of colour with a ragged edge, white between them
          const rag = 0.45 * (hash(floor(s * 22) + i * 31, floor(v * 60)) - 0.5)
          const m1 = (s - f.z) / 0.085, n1 = (v - 0.025) / 0.1
          const m2 = (s - f.w) / 0.075, n2 = (v + 0.03) / 0.085
          const m3 = (s - 0.1) / 0.055, n3 = v / 0.085
          const red = across < 0.92 && min(min(m1 * m1 + n1 * n1, m2 * m2 + n2 * n2), m3 * m3 + n3 * n3) < 1 + rag
          const paint = RED.at(i)
          const eye = s > 0.05 && s < 0.095 && across > 0.5 && across < 0.86
          // lit from the upper left
          const lit = 0.97 - 0.3 * across * across - 0.22 * across * (v * (hx + hy) > 0 ? 1 : -0.35)
          tile = 1
          tr = (red ? paint.x : 236) * lit
          tg = (red ? paint.y : 230) * lit
          tb = (red ? paint.z : 218) * lit
          face = eye ? 11 : lit > 0.9 ? 1 : lit > 0.8 ? 2 : lit > 0.7 ? 3 : lit > 0.6 ? 4 : lit > 0.52 ? 5 : 6
          ink = eye ? 0.92 : 0.42
          ir = tr * (eye ? 0.2 : 0.45)
          ig = tg * (eye ? 0.2 : 0.45)
          ib = tb * (eye ? 0.2 : 0.45)
        } else if (onTail || onFin) {
          // fins are glass: strokes along their rays over a faint tile
          const lean = hx * hy
          tile = 0.2
          tr = 180
          tg = 188
          tb = 186
          face = lean > 0.2 ? 8 : lean < -0.2 ? 7 : abs(hx) > abs(hy) ? 2 : 9
          ink = 0.55
          ir = 220
          ig = 222
          ib = 214
        }
      }
    }
  }

  // lily pads float over the koi
  for (let i = 0; i < 3; i++) {
    const w = PADS.at(i)
    const dx = (cx - wide * w.x) / CW, dy = (cy - tall * w.y) / CW
    const far = sqrt(dx * dx + dy * dy), sx = far > 0.1 ? dx / far : 0, sy = far > 0.1 ? dy / far : 0
    const sway = w.w + 0.05 * sin(time * 0.3 + w.z)
    const notch = far > w.z * 0.16 && sx * cos(sway) + sy * sin(sway) > 0.975
    if (far < w.z && !notch) {
      const rim = far > w.z - 1.1, vein = hash(col + i * 7, row) > 0.93
      tile = 1
      tr = rim ? 122 : vein ? 44 : 24
      tg = rim ? 78 : vein ? 98 : 74
      tb = rim ? 68 : vein ? 76 : 60
      face = 1
      ink = 0.3
      ir = 90
      ig = 140
      ib = 112
      shade = 0
    }
  }

  // a press sends out one ring
  for (const q of pointers) {
    if (q.down > 0.5 && q.age < 1) {
      const qx = cx - q.at.x, qy = cy - (tall - q.at.y)
      const out = sqrt(qx * qx + qy * qy) - 20 - 210 * sqrt(q.age)
      if (abs(out) < 9 && tile < 0.5) {
        face = abs(qx) > abs(qy) * 2 ? 9 : abs(qy) > abs(qx) * 2 ? 2 : qx * qy > 0 ? 7 : 8
        ink = 0.75 * (1 - q.age)
        ir = 235
        ig = 230
        ib = 220
      }
    }
  }

  const dark = 1 - shade
  r = r * dark
  g = g * dark
  b = b * dark
  if (tile > 0) {
    r = mix(r, tr, tile)
    g = mix(g, tg, tile)
    b = mix(b, tb, tile)
  }
  if (wantInk) {
    return vec4(mix(r, ir, ink) / 255, mix(g, ig, ink) / 255, mix(b, ib, ink) / 255, face + 1)
  }
  return vec4(r / 255, g / 255, b / 255, tile > 0 ? 1 : 0)
}

// The pond is worked out once a cell, not once a pixel: a texel to a cell, enough for a window of 3200 by 3120 points.
const ground = buffer({ size: [320, 240], float: 16, filter: 'nearest' }, p => cell(floor(p.cell.x), floor(p.cell.y), false))
const inked = buffer({ size: [320, 240], float: 16, filter: 'nearest' }, p => cell(floor(p.cell.x), floor(p.cell.y), true))

const pond = picture(p => {
  const x = p.point.x, y = size.y - p.point.y
  const col = floor(x / CW), row = floor(y / CH)
  const inX = x - col * CW, inY = y - row * CH
  const under = ground.at(vec2(col, row)), over = inked.at(vec2(col, row))
  let r = under.x, g = under.y, b = under.z
  // a hair of water between one tile and the next
  if (under.w > 0.5 && (inX < 0.5 || inX > CW - 0.5 || inY < 0.5 || inY > CH - 0.5)) {
    r = 0.055
    g = 0.165
    b = 0.196
  }
  // the character: four by seven dots in the middle of the cell
  const dotX = floor((inX - 2.2) / 1.4), dotY = floor((inY - 1.9) / 1.32), face = floor(over.w + 0.5) - 1
  if (face >= 0 && dotX >= 0 && dotX < 4 && dotY >= 0 && dotY < 7) {
    const lit = int(FACE.at(face) >>> int((6 - dotY) * 4 + 3 - dotX)) & int(1)
    if (lit > 0) {
      r = over.x
      g = over.y
      b = over.z
    }
  }
  return vec4(r, g, b, 1)
})

export default shader({ fps: 30, passes: [ground, inked, pond] })
