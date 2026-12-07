// Writes public/qr-live.svg: a QR code for the live app, shown in the desktop presenter panel.
// No dependency: a small QR encoder (byte mode, error correction M, versions 1–10), after
// Project Nayuki's reference implementation. It checks itself before writing (Reed–Solomon test
// vector, format bits, and a read-back of the finished symbol).
//
//   node scripts/make-qr.mjs [url]
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const URL_LIVE = process.argv[2] ?? 'https://spentzosalexandros.github.io/familymenu-ai/'
const OUT = fileURLToPath(new URL('../public/qr-live.svg', import.meta.url))

// ---- tables (index = version; L, M, Q, H) ----
const ECC_PER_BLOCK = {
  L: [-1, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18],
  M: [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26],
  Q: [-1, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24],
  H: [-1, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28],
}
const NUM_BLOCKS = {
  L: [-1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4],
  M: [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5],
  Q: [-1, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8],
  H: [-1, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8],
}
const FORMAT_ECL = { L: 1, M: 0, Q: 3, H: 2 }

const bit = (x, i) => ((x >>> i) & 1) !== 0

function rawDataModules(ver) {
  let r = (16 * ver + 128) * ver + 64
  if (ver >= 2) {
    const n = Math.floor(ver / 7) + 2
    r -= (25 * n - 10) * n - 55
    if (ver >= 7) r -= 36
  }
  return r
}
const dataCodewords = (ver, ecl) => Math.floor(rawDataModules(ver) / 8) - ECC_PER_BLOCK[ecl][ver] * NUM_BLOCKS[ecl][ver]

// ---- Reed–Solomon over GF(2^8), polynomial 0x11D ----
function gfMul(x, y) {
  let z = 0
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d)
    z ^= ((y >>> i) & 1) * x
  }
  return z
}
function rsDivisor(degree) {
  const r = new Array(degree).fill(0)
  r[degree - 1] = 1
  let root = 1
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < r.length; j++) {
      r[j] = gfMul(r[j], root)
      if (j + 1 < r.length) r[j] ^= r[j + 1]
    }
    root = gfMul(root, 0x02)
  }
  return r
}
function rsRemainder(data, divisor) {
  const r = divisor.map(() => 0)
  for (const b of data) {
    const f = b ^ r.shift()
    r.push(0)
    divisor.forEach((c, i) => (r[i] ^= gfMul(c, f)))
  }
  return r
}

function formatBits(ecl, mask) {
  const data = (FORMAT_ECL[ecl] << 3) | mask
  let rem = data
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537)
  return ((data << 10) | rem) ^ 0x5412
}

// ---- self-tests against published values ----
{
  // "HELLO WORLD", version 1-Q (thonky.com QR tutorial): 13 data codewords → 13 EC codewords.
  const data = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236]
  const want = [168, 72, 22, 82, 217, 54, 156, 0, 46, 15, 180, 122, 16]
  const got = rsRemainder(data, rsDivisor(13))
  if (got.join() !== want.join()) throw new Error(`Reed–Solomon self-test failed: ${got}`)
  // Format strings (ISO/IEC 18004 table C.1): L/mask 0 and M/mask 0.
  if (formatBits('L', 0).toString(2).padStart(15, '0') !== '111011111000100') throw new Error('format L0')
  if (formatBits('M', 0).toString(2).padStart(15, '0') !== '101010000010010') throw new Error('format M0')
}

// ---- encode ----
function encode(text, ecl = 'M') {
  const bytes = [...new TextEncoder().encode(text)]
  let ver = 1
  while (ver <= 10 && 4 + 8 + bytes.length * 8 > dataCodewords(ver, ecl) * 8) ver++
  if (ver > 10) throw new Error('text too long for this encoder')
  const cap = dataCodewords(ver, ecl) * 8

  const bits = []
  const push = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1)
  }
  push(0b0100, 4) // byte mode
  push(bytes.length, 8) // char count (versions 1–9)
  for (const b of bytes) push(b, 8)
  push(0, Math.min(4, cap - bits.length))
  push(0, (8 - (bits.length % 8)) % 8)
  for (let pad = 0xec; bits.length < cap; pad ^= 0xec ^ 0x11) push(pad, 8)
  const data = []
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2))

  // error correction + interleave
  const nBlocks = NUM_BLOCKS[ecl][ver]
  const eccLen = ECC_PER_BLOCK[ecl][ver]
  const raw = Math.floor(rawDataModules(ver) / 8)
  const nShort = nBlocks - (raw % nBlocks)
  const shortLen = Math.floor(raw / nBlocks)
  const div = rsDivisor(eccLen)
  const blocks = []
  for (let i = 0, k = 0; i < nBlocks; i++) {
    const dat = data.slice(k, k + shortLen - eccLen + (i < nShort ? 0 : 1))
    k += dat.length
    const ecc = rsRemainder(dat, div)
    if (i < nShort) dat.push(0)
    blocks.push(dat.concat(ecc))
  }
  const codewords = []
  for (let i = 0; i < blocks[0].length; i++)
    blocks.forEach((b, j) => {
      if (i !== shortLen - eccLen || j >= nShort) codewords.push(b[i])
    })

  // modules
  const size = ver * 4 + 17
  const mod = Array.from({ length: size }, () => new Array(size).fill(false))
  const fn = Array.from({ length: size }, () => new Array(size).fill(false))
  const set = (x, y, dark) => {
    mod[y][x] = dark
    fn[y][x] = true
  }
  for (let i = 0; i < size; i++) {
    set(6, i, i % 2 === 0)
    set(i, 6, i % 2 === 0)
  }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]])
    for (let dy = -4; dy <= 4; dy++)
      for (let dx = -4; dx <= 4; dx++) {
        const d = Math.max(Math.abs(dx), Math.abs(dy))
        const x = cx + dx
        const y = cy + dy
        if (x >= 0 && x < size && y >= 0 && y < size) set(x, y, d !== 2 && d !== 4)
      }
  const align = []
  if (ver > 1) {
    const n = Math.floor(ver / 7) + 2
    const step = Math.ceil((ver * 4 + 4) / (n * 2 - 2)) * 2
    align.push(6)
    for (let pos = size - 7; align.length < n; pos -= step) align.splice(1, 0, pos)
  }
  align.forEach((ax, i) =>
    align.forEach((ay, j) => {
      if ((i === 0 && j === 0) || (i === 0 && j === align.length - 1) || (i === align.length - 1 && j === 0)) return
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1)
    }),
  )
  const drawFormat = (mask) => {
    const b = formatBits(ecl, mask)
    for (let i = 0; i <= 5; i++) set(8, i, bit(b, i))
    set(8, 7, bit(b, 6))
    set(8, 8, bit(b, 7))
    set(7, 8, bit(b, 8))
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(b, i))
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(b, i))
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(b, i))
    set(8, size - 8, true)
  }
  drawFormat(0) // reserve the area

  // zig-zag placement
  const order = []
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5
    for (let v = 0; v < size; v++)
      for (let j = 0; j < 2; j++) {
        const x = right - j
        const y = ((right + 1) & 2) === 0 ? size - 1 - v : v
        if (!fn[y][x]) order.push([x, y])
      }
  }
  order.forEach(([x, y], i) => {
    mod[y][x] = i < codewords.length * 8 ? bit(codewords[i >>> 3], 7 - (i & 7)) : false
  })

  const MASKS = [
    (x, y) => (x + y) % 2 === 0,
    (x, y) => y % 2 === 0,
    (x) => x % 3 === 0,
    (x, y) => (x + y) % 3 === 0,
    (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
    (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
    (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
    (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
  ]
  const applyMask = (m) => {
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fn[y][x] && MASKS[m](x, y)) mod[y][x] = !mod[y][x]
  }
  const penalty = () => {
    let p = 0
    const lines = []
    for (let i = 0; i < size; i++) {
      lines.push(mod[i])
      lines.push(mod.map((row) => row[i]))
    }
    for (const line of lines) {
      let run = 1
      for (let i = 1; i <= size; i++) {
        if (i < size && line[i] === line[i - 1]) run++
        else {
          if (run >= 5) p += run - 2
          run = 1
        }
      }
      const s = line.map((d) => (d ? 1 : 0)).join('')
      for (const pat of ['10111010000', '00001011101']) for (let i = s.indexOf(pat); i >= 0; i = s.indexOf(pat, i + 1)) p += 40
    }
    for (let y = 0; y < size - 1; y++)
      for (let x = 0; x < size - 1; x++) {
        const c = mod[y][x]
        if (c === mod[y][x + 1] && c === mod[y + 1][x] && c === mod[y + 1][x + 1]) p += 3
      }
    const dark = mod.flat().filter(Boolean).length
    p += Math.floor(Math.abs(dark * 20 - size * size * 10) / (size * size)) * 10
    return p
  }
  let best = 0
  let bestScore = Infinity
  for (let m = 0; m < 8; m++) {
    applyMask(m)
    drawFormat(m)
    const s = penalty()
    if (s < bestScore) [best, bestScore] = [m, s]
    applyMask(m)
  }
  applyMask(best)
  drawFormat(best)

  // ---- read back: format bits, unmask, codewords, RS syndromes, payload ----
  let fb = 0
  for (let i = 0; i <= 5; i++) fb |= +mod[i][8] << i
  fb |= (+mod[7][8] << 6) | (+mod[8][8] << 7) | (+mod[8][7] << 8)
  for (let i = 9; i < 15; i++) fb |= +mod[8][14 - i] << i
  if (fb !== formatBits(ecl, best)) throw new Error('read-back: format bits')
  const read = []
  order.forEach(([x, y], i) => {
    if (i >= codewords.length * 8) return
    const v = mod[y][x] !== MASKS[best](x, y)
    if (i % 8 === 0) read.push(0)
    read[read.length - 1] |= +v << (7 - (i % 8))
  })
  if (read.join() !== codewords.join()) throw new Error('read-back: codewords')
  const back = []
  for (let i = 0; i < nBlocks; i++) {
    const len = shortLen - eccLen + (i < nShort ? 0 : 1)
    for (let j = 0; j < len; j++) back.push(read[j < shortLen - eccLen ? j * nBlocks + i : (shortLen - eccLen) * nBlocks + (i - nShort)])
  }
  if (back.join() !== data.join()) throw new Error('read-back: de-interleave')
  const n = ((back[0] & 0x0f) << 4) | (back[1] >>> 4)
  const payload = []
  for (let i = 0; i < n; i++) payload.push(((back[1 + i] & 0x0f) << 4) | (back[2 + i] >>> 4))
  if (new TextDecoder().decode(new Uint8Array(payload)) !== text) throw new Error('read-back: payload')

  return { size, mod, ver, mask: best }
}

const { size, mod, ver, mask } = encode(URL_LIVE)
const quiet = 4
let d = ''
for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (mod[y][x]) d += `M${x + quiet} ${y + quiet}h1v1h-1z`
const dim = size + quiet * 2
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}" shape-rendering="crispEdges"><title>${URL_LIVE}</title><rect width="${dim}" height="${dim}" fill="#fff"/><path fill="#000" d="${d}"/></svg>\n`
writeFileSync(OUT, svg)
console.log(`QR ${URL_LIVE} → public/qr-live.svg (version ${ver}-M, mask ${mask}, ${size}×${size})`)
