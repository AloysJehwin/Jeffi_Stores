// Festive motifs drawn as SVG (viewBox 0 0 400 400). Classes: mt = stroke to draw, mf = shape to pop,
// fl = flame to flicker, tw = star to twinkle.
const C = 200
const GOLD = '#c9a24e', LIGHT = '#f4dfa6', ROSE = '#e9c4c6'
const pt = (r, a) => [C + r * Math.cos(a), C + r * Math.sin(a)]
const f = n => n.toFixed(1)

function petal(r1, r2, w, a) {
  const [x1, y1] = pt(r1, a), [x2, y2] = pt(r2, a)
  const m = (r1 + r2) / 2
  const [c1x, c1y] = pt(Math.hypot(m, w), a + Math.atan2(w, m))
  const [c2x, c2y] = pt(Math.hypot(m, w), a - Math.atan2(w, m))
  return `M${f(x1)} ${f(y1)} Q${f(c1x)} ${f(c1y)} ${f(x2)} ${f(y2)} Q${f(c2x)} ${f(c2y)} ${f(x1)} ${f(y1)}Z`
}
const ring = (r, sw = 2, c = GOLD) => `<circle class="mt" cx="${C}" cy="${C}" r="${r}" fill="none" stroke="${c}" stroke-width="${sw}"/>`
const petals = (n, r1, r2, w, c = GOLD, off = 0) => Array.from({ length: n }, (_, i) => `<path class="mt" d="${petal(r1, r2, w, (i / n) * Math.PI * 2 + off)}" fill="none" stroke="${c}" stroke-width="2.2"/>`).join('')
function star(x, y, r, cls = 'tw') {
  const d = `M${x} ${y - r}C${x + r * 0.15} ${y - r * 0.15} ${x + r * 0.15} ${y - r * 0.15} ${x + r} ${y}C${x + r * 0.15} ${y + r * 0.15} ${x + r * 0.15} ${y + r * 0.15} ${x} ${y + r}C${x - r * 0.15} ${y + r * 0.15} ${x - r * 0.15} ${y + r * 0.15} ${x - r} ${y}C${x - r * 0.15} ${y - r * 0.15} ${x - r * 0.15} ${y - r * 0.15} ${x} ${y - r}Z`
  return `<path class="${cls}" d="${d}" fill="${LIGHT}"/>`
}

const MOTIFS = {
  mandala: () => ring(30) + petals(8, 30, 78, 18) + ring(86, 1.5) + petals(12, 86, 132, 16, LIGHT, 0.26) + ring(140) + petals(16, 140, 178, 12, GOLD, 0.1) + ring(186, 1.2, ROSE) + `<circle class="mf" cx="${C}" cy="${C}" r="12" fill="${LIGHT}"/>`,
  pookalam: () => {
    const cols = ['#e07a2f', '#f2c14e', '#b8323f', '#5e8c3a', '#f4dfa6', '#7b3f8c']
    let s = ''
    ;[[180, 24], [140, 18], [100, 12], [62, 8]].forEach(([r, n], k) => {
      for (let i = 0; i < n; i++) {
        const a1 = (i / n) * Math.PI * 2, a2 = ((i + 1) / n) * Math.PI * 2
        const [x1, y1] = pt(r, a1), [x2, y2] = pt(r, a2)
        s += `<path class="mf" d="M${C} ${C}L${f(x1)} ${f(y1)}A${r} ${r} 0 0 1 ${f(x2)} ${f(y2)}Z" fill="${cols[(i + k) % cols.length]}" opacity=".9"/>`
      }
    })
    return s + ring(180, 3, LIGHT) + ring(140, 3, LIGHT) + ring(100, 3, LIGHT) + ring(62, 3, LIGHT) + petals(8, 6, 58, 12, LIGHT)
  },
  diyas: () => [100, 200, 300].map((x, i) => {
    const y = i === 1 ? 250 : 270, s = i === 1 ? 1.25 : 1
    const bw = 70 * s, bh = 34 * s
    return `<circle class="mf" cx="${x}" cy="${y - 50 * s}" r="${46 * s}" fill="rgba(244,223,166,.16)"/>` +
      `<path class="mt" d="M${x - bw} ${y}Q${x} ${y + bh * 2.2} ${x + bw} ${y}Z" fill="none" stroke="${GOLD}" stroke-width="3"/>` +
      `<path class="mt" d="M${x - bw * 0.7} ${y + bh * 0.5}Q${x} ${y + bh * 1.2} ${x + bw * 0.7} ${y + bh * 0.5}" fill="none" stroke="${ROSE}" stroke-width="2"/>` +
      `<path class="fl" d="M${x} ${y - 78 * s}C${x + 18 * s} ${y - 44 * s} ${x + 14 * s} ${y - 12 * s} ${x} ${y - 6 * s}C${x - 14 * s} ${y - 12 * s} ${x - 18 * s} ${y - 44 * s} ${x} ${y - 78 * s}Z" fill="${LIGHT}" style="transform-origin:${x}px ${y - 6 * s}px"/>`
  }).join('') + star(60, 90, 12) + star(340, 70, 16) + star(250, 40, 9),
  colours: () => {
    const cols = ['#e0457b', '#f2a03d', '#3fa66a', '#3f7ad1', '#f2d23d', '#8e4fc7', '#ff7a59']
    return cols.map((c, i) => {
      const [x, y] = pt(60 + (i % 3) * 40, (i / cols.length) * Math.PI * 2)
      const r = 54 + (i % 3) * 14
      return `<path class="mf" d="M${f(x - r)} ${f(y)}C${f(x - r)} ${f(y - r * 1.1)} ${f(x + r * 0.9)} ${f(y - r)} ${f(x + r)} ${f(y - r * 0.1)}C${f(x + r * 1.1)} ${f(y + r * 0.9)} ${f(x - r * 0.4)} ${f(y + r * 1.1)} ${f(x - r)} ${f(y)}Z" fill="${c}" opacity=".78"/>` +
        `<circle class="mf" cx="${f(x + r * 1.2)}" cy="${f(y - r * 0.8)}" r="${8 + (i % 2) * 6}" fill="${c}" opacity=".8"/>`
    }).join('')
  },
  kolam: () => {
    let s = ''
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) if (Math.abs(i) + Math.abs(j) <= 3) s += `<circle class="mf" cx="${C + i * 56}" cy="${C + j * 56}" r="5" fill="${LIGHT}"/>`
    ;[60, 115, 170].forEach(r => { s += `<rect class="mt" x="${C - r}" y="${C - r}" width="${r * 2}" height="${r * 2}" rx="${r * 0.45}" transform="rotate(45 ${C} ${C})" fill="none" stroke="${GOLD}" stroke-width="2.6"/>` })
    ;[0, 1, 2, 3].forEach(k => { const [x, y] = pt(118, k * Math.PI / 2); s += `<circle class="mt" cx="${f(x)}" cy="${f(y)}" r="30" fill="none" stroke="${ROSE}" stroke-width="2.2"/>` })
    return s
  },
  crescent: () => `<path class="mt" d="M250 60A140 140 0 1 0 250 340A112 112 0 1 1 250 60Z" fill="rgba(244,223,166,.12)" stroke="${GOLD}" stroke-width="3"/>` +
    star(300, 130, 22) + star(330, 230, 12) + star(270, 300, 9) + star(120, 70, 8) + star(90, 330, 10),
  stars: () => [[80, 90, 22], [300, 70, 16], [200, 180, 30], [110, 290, 14], [320, 300, 24], [230, 340, 10], [40, 200, 10], [360, 180, 12]].map(([x, y, r]) => star(x, y, r)).join('') + ring(150, 1.2, ROSE),
  rakhi: () => `<path class="mt" d="M0 200C60 180 120 220 160 200M240 200C280 180 340 220 400 200" fill="none" stroke="${ROSE}" stroke-width="5" stroke-linecap="round"/>` +
    petals(10, 24, 74, 18) + ring(82, 2.5) + `<circle class="mf" cx="${C}" cy="${C}" r="22" fill="${LIGHT}"/>` +
    [60, 100, 300, 340].map(x => `<circle class="mf" cx="${x}" cy="${200 + (x % 3) * 3}" r="9" fill="${GOLD}"/>`).join(''),
}

export const motif = name => `<svg viewBox="0 0 400 400" overflow="visible">${(MOTIFS[name] || MOTIFS.mandala)()}</svg>`
export const MOTIF_NAMES = Object.keys(MOTIFS)
