// Renders the GitHub profile README as SVG pieces, each in three versions: wide for light pages, wide
// for dark pages, and one narrow version for phones that follows the reader's light/dark setting.
// Design: an ink-wash album. Paper, ink, a vermilion seal; the works are four notes on a staff.
// Everything shown comes from data/config.json, which holds public information only.
// Usage: npm run render   (PROFILE_NOW=2027-03-01 to preview another date)
import { readFile, writeFile, readdir, rm } from 'node:fs/promises';
import * as T from './type.mjs';

const root = new URL('..', import.meta.url);
const cfg = JSON.parse(await readFile(new URL('data/config.json', root), 'utf8'));
const NOW = process.env.PROFILE_NOW ? new Date(process.env.PROFILE_NOW) : new Date();
const here = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Shanghai', year: 'numeric', month: 'numeric' })
  .formatToParts(NOW).map((p) => [p.type, Number(p.value)]));

// The inscription is signed the way a painting is: sexagenary year and season.
const ganzhi = (() => {
  const y = here.month < 2 ? here.year - 1 : here.year; // close enough to the lunar new year
  return '甲乙丙丁戊己庚辛壬癸'[(y - 4) % 10] + '子丑寅卯辰巳午未申酉戌亥'[(y - 4) % 12];
})();
const season = ['冬', '冬', '春', '春', '春', '夏', '夏', '夏', '秋', '秋', '秋', '冬'][here.month - 1];

// ---------- colour ----------
// Every colour is a class, so the narrow piece can switch all of them with one media query.
const THEMES = {
  light: {
    ink: '#2a2622', sub: '#5e5852', muted: '#9b948b', line: '#e6e0d7', seal: '#b5402c', paper: '#fbf8f3',
    indigo: '#4f6874', m1: '#dde3e4', m2: '#adbabd', m3: '#627480', orb: '#c9553c', water: '#a3b3b8', mist: '#ffffff', bg: '#ffffff',
  },
  dark: {
    ink: '#ebe5da', sub: '#b6afa5', muted: '#7f796f', line: '#2a3038', seal: '#c9533d', paper: '#141920',
    indigo: '#9fbac8', m1: '#1c2531', m2: '#2b3a4c', m3: '#4a5e72', orb: '#efe6cf', water: '#3e5062', mist: '#0d1117', bg: '#0d1117',
  },
};
const KEYS = Object.keys(THEMES.light);
const rules = (t) => KEYS.map((k) => `.f-${k}{fill:${t[k]}}.s-${k}{stroke:${t[k]}}.c-${k}{stop-color:${t[k]}}`).join('');
const colours = (mode) => mode === 'light' ? `${rules(THEMES.light)}.night{display:none}`
  : mode === 'dark' ? `${rules(THEMES.dark)}.day{display:none}`
  : `${rules(THEMES.light)}.night{display:none}@media (prefers-color-scheme:dark){${rules(THEMES.dark)}.day{display:none}.night{display:inline}}`;

const MOTION = [
  '@keyframes rise{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}.rise{animation:rise 1s cubic-bezier(.2,.7,.2,1) both}',
  '@keyframes fade{from{opacity:0}to{opacity:1}}.fade{animation:fade 2.4s ease-out both}',
  '@keyframes draw{to{stroke-dashoffset:0}}.draw{stroke-dasharray:1;stroke-dashoffset:1;animation:draw 2.2s cubic-bezier(.5,.1,.2,1) forwards}',
  '@keyframes drift{from{transform:translateX(-14px)}to{transform:translateX(14px)}}.drift{animation:drift 22s ease-in-out infinite alternate}',
  '@keyframes bob{0%,100%{transform:translateY(0)}50%{transform:translateY(1.6px)}}.bob{animation:bob 5.5s ease-in-out infinite}',
  '@keyframes fly{from{transform:translate(0,0)}to{transform:translate(-26px,-6px)}}.fly{animation:fly 16s ease-in-out infinite alternate}',
  '@keyframes blink{0%,49%{opacity:1}50%,100%{opacity:0}}.blink{animation:blink 1.1s infinite}',
  '@keyframes glow{0%,100%{opacity:.55}50%{opacity:.85}}.glow{animation:glow 7s ease-in-out infinite}',
  '@media (prefers-reduced-motion:reduce){.rise,.fade,.draw,.drift,.bob,.fly,.blink,.glow{animation:none}.draw{stroke-dashoffset:0}}',
].join('');

// ---------- primitives ----------
const r1 = (n) => Math.round(n * 10) / 10;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
let uid = 0;
const id = (p) => `${p}${++uid}`;

const text = (x, y, str, { size, face = 'kai', fill = 'ink', anchor, spacing = 0, opacity } = {}) => {
  const { d } = T.line(x, y, str, { size, face, anchor, spacing });
  return `<path class="f-${fill}"${opacity !== undefined ? ` opacity="${opacity}"` : ''} d="${d}"/>`;
};
const tw = (str, size, face = 'kai', spacing = 0) => T.width(str, { size, face, spacing });
const rise = (delay, inner) => `<g class="rise" style="animation-delay:${delay}s">${inner}</g>`;
const hline = (x1, x2, y, cls = 'line', { sw = 1, opacity = 1 } = {}) =>
  `<line x1="${r1(x1)}" y1="${r1(y)}" x2="${r1(x2)}" y2="${r1(y)}" class="s-${cls}" stroke-width="${sw}" stroke-linecap="round" opacity="${opacity}"/>`;

// Narrow pieces paint the page colour behind themselves, so they stay readable if GitHub's theme and
// the system's disagree. Chips and seals have their own fill and skip it.
const svg = (mode, w, h, title, body, { page = true } = {}) => {
  uid = 0;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(title)}">` +
    `<title>${esc(title)}</title><style>${colours(mode)}${MOTION}</style>${FILTERS}` +
    (stacked(mode) && page ? `<rect width="${w}" height="${h}" class="f-bg"/>` : '') + `${body}</svg>\n`;
};

// Brush edges and the speckle of a seal pressed onto paper.
const FILTERS = '<defs>' +
  '<filter id="brush" x="-5%" y="-20%" width="110%" height="140%"><feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="4"/><feDisplacementMap in="SourceGraphic" scale="3.2"/></filter>' +
  '<filter id="stamp" x="-10%" y="-10%" width="120%" height="120%"><feTurbulence type="fractalNoise" baseFrequency="0.06" numOctaves="2" seed="9" result="w"/>' +
  '<feDisplacementMap in="SourceGraphic" in2="w" scale="1.3" result="d"/><feTurbulence type="fractalNoise" baseFrequency="0.55" numOctaves="2" seed="2" result="n"/>' +
  '<feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -14 10.4" result="holes"/><feComposite in="d" in2="holes" operator="in"/></filter>' +
  '<filter id="press" x="-10%" y="-10%" width="120%" height="120%"><feTurbulence type="fractalNoise" baseFrequency="0.08" numOctaves="2" seed="5"/><feDisplacementMap in="SourceGraphic" scale="1.1"/></filter>' +
  '</defs>';

// A seal: vermilion block, characters reversed out in paper colour, one or two columns.
function seal(x, y, cols, { size = 15, pad = 6, rotate = -3, face = 'kai', filter = size >= 14 ? 'stamp' : 'press' } = {}) {
  const rows = Math.max(...cols.map((c) => [...c].length));
  const w = cols.length * size * 1.05 + pad * 2 - size * 0.05;
  const h = rows * size * 1.05 + pad * 2 - size * 0.05;
  let chars = '';
  cols.forEach((col, i) => {
    const cx = x + w - pad - size / 2 - i * size * 1.05; // right to left
    chars += `<path class="f-paper" d="${T.column(cx, y + pad - size * 0.06, col, { size, gap: 1.05, face })}"/>`;
  });
  return { w, h, svg: `<g filter="url(#${filter})" transform="rotate(${rotate} ${r1(x + w / 2)} ${r1(y + h / 2)})"><rect x="${r1(x)}" y="${r1(y)}" width="${r1(w)}" height="${r1(h)}" rx="2.5" class="f-seal"/>${chars}</g>` };
}

// ---------- landscape ----------
const rng = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
// Smooth value noise sampled along x.
function noise(seed, span) {
  const r = rng(seed);
  const knots = Array.from({ length: 64 }, () => r());
  return (x) => {
    const p = x / span, i = Math.floor(p), f = p - i, s = (1 - Math.cos(f * Math.PI)) / 2;
    return knots[i % 64] * (1 - s) + knots[(i + 1) % 64] * s;
  };
}
function ridge(x0, x1, base, amp, seed, { peaks = 3, step = 5 } = {}) {
  const r = rng(seed);
  const bumps = Array.from({ length: peaks }, () => ({ c: x0 + (x1 - x0) * (0.15 + 0.75 * r()), w: (x1 - x0) * (0.11 + 0.15 * r()), h: 0.55 + 0.45 * r() }));
  const coarse = noise(seed + 1, 34), fine = noise(seed + 2, 9);
  const pts = [];
  for (let x = x0; x <= x1 + 0.01; x += step) {
    let h = 0;
    for (const b of bumps) h = Math.max(h, b.h * Math.exp(-(((x - b.c) / b.w) ** 2)));
    h = h * (0.82 + 0.3 * coarse(x)) + 0.05 * fine(x);
    const edge = Math.min(1, (x - x0) / 40, (x1 - x) / 40);
    pts.push([x, base - amp * h * Math.max(0, edge) ** 0.6]);
  }
  return pts;
}
const smooth = (pts) => {
  let d = `M${r1(pts[0][0])} ${r1(pts[0][1])}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
    d += `C${r1(p1[0] + (p2[0] - p0[0]) / 6)} ${r1(p1[1] + (p2[1] - p0[1]) / 6)} ${r1(p2[0] - (p3[0] - p1[0]) / 6)} ${r1(p2[1] - (p3[1] - p1[1]) / 6)} ${r1(p2[0])} ${r1(p2[1])}`;
  }
  return d;
};
// A wash of ink: dense along the ridge, thinning to nothing at the foot.
function mountain(pts, foot, cls, { outline = false, density = 0.95 } = {}) {
  const g = id('m');
  const top = Math.min(...pts.map((p) => p[1]));
  const ridgeD = smooth(pts);
  const body = `${ridgeD}L${r1(pts.at(-1)[0])} ${foot}L${r1(pts[0][0])} ${foot}Z`;
  return `<defs><linearGradient id="${g}" x1="0" y1="${r1(top)}" x2="0" y2="${foot}" gradientUnits="userSpaceOnUse">` +
    `<stop offset="0" class="c-${cls}" stop-opacity="${density}"/><stop offset=".45" class="c-${cls}" stop-opacity="${r1(density * 0.55)}"/><stop offset="1" class="c-${cls}" stop-opacity="0"/></linearGradient></defs>` +
    `<path d="${body}" fill="url(#${g})"/>` +
    (outline ? `<path d="${ridgeD}" fill="none" class="s-ink" stroke-width="1.1" opacity=".38" filter="url(#brush)"/>` : '');
}
function mist(cx, cy, rx, ry, delay = 0) {
  const g = id('mist');
  return `<defs><radialGradient id="${g}"><stop offset="0" class="c-mist" stop-opacity=".95"/><stop offset="1" class="c-mist" stop-opacity="0"/></radialGradient></defs>` +
    `<g class="drift" style="animation-delay:-${delay}s"><ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="url(#${g})"/></g>`;
}
// Red sun by day, a crescent moon by night.
function orb(cx, cy, r) {
  const halo = id('halo'), cut = id('cut');
  return `<defs><radialGradient id="${halo}"><stop offset=".45" class="c-orb" stop-opacity=".35"/><stop offset="1" class="c-orb" stop-opacity="0"/></radialGradient>` +
    `<mask id="${cut}"><rect x="${cx - r * 2}" y="${cy - r * 2}" width="${r * 4}" height="${r * 4}" fill="#fff"/><circle cx="${r1(cx + r * 0.45)}" cy="${r1(cy - r * 0.25)}" r="${r1(r * 0.92)}" fill="#000"/></mask></defs>` +
    `<circle class="glow" cx="${cx}" cy="${cy}" r="${r * 2.1}" fill="url(#${halo})"/>` +
    `<circle class="day f-orb" cx="${cx}" cy="${cy}" r="${r}" opacity=".88" filter="url(#brush)"/>` +
    `<circle class="night f-orb" cx="${cx}" cy="${cy}" r="${r}" mask="url(#${cut})"/>`;
}
// A lone figure in a straw hat, fishing from a small boat.
function boat(x, y, s = 1) {
  return `<g transform="translate(${x} ${y}) scale(${s})"><g class="bob">` +
    '<path class="f-ink" d="M-24-1Q-6 6.5 22-3.2L19.5-1.2Q-4 3.4-24-1Z"/>' +
    '<path class="f-ink" d="M-6-1.6L-4.6-10.5Q-2.4-12.2-.4-10.6L1.2-1.8Z"/>' +
    '<path class="f-ink" d="M-9.6-10.4Q-2.6-17.6 6.2-10.6Q-1.8-12.1-9.6-10.4Z"/>' +
    '<path class="s-ink" fill="none" stroke-width=".8" stroke-linecap="round" d="M.6-6.4Q14-16 30-25"/>' +
    '<path class="s-ink" fill="none" stroke-width=".4" opacity=".55" d="M30-25L31.5 3"/></g>' +
    '<path class="s-water" stroke-width=".9" stroke-linecap="round" opacity=".8" d="M-20 4.5H14M-12 8H8M-4 11.2H3"/></g>';
}
const birds = (list) => `<g class="fly">${list.map(([x, y, s]) =>
  `<path class="s-ink" fill="none" stroke-width="${r1(1.1 / s) / 1}" stroke-linecap="round" opacity=".7" transform="translate(${x} ${y}) scale(${s})" d="M0 0Q2.6-2.8 5.2 0Q7.8-2.8 10.4 0"/>`).join('')}</g>`;
const ripples = (x0, x1, y0, rows, seed) => {
  const r = rng(seed);
  let out = '';
  for (let i = 0; i < rows; i++) {
    const y = y0 + i * 6.5, a = x0 + r() * (x1 - x0) * 0.6, len = 20 + r() * 70;
    out += hline(a, Math.min(x1, a + len), y, 'water', { sw: 0.9, opacity: r1(0.75 - i * 0.12) });
  }
  return out;
};
const fadeMask = (x0, x1, y0, y1, { left = 60, right = 0, bottom = 0 } = {}) => {
  const m = id('fm'), gx = id('gx'), gy = id('gy');
  const fx = (v) => r1(v / (x1 - x0)), fy = (v) => r1(v / (y1 - y0));
  return {
    id: m,
    def: `<defs><linearGradient id="${gx}" x1="${x0}" x2="${x1}" y1="0" y2="0" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#fff" stop-opacity="0"/>` +
      `<stop offset="${fx(left)}" stop-color="#fff"/><stop offset="${1 - fx(right)}" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="${right ? 0 : 1}"/></linearGradient>` +
      `<linearGradient id="${gy}" x1="0" x2="0" y1="${y0}" y2="${y1}" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#fff"/><stop offset="${1 - fy(bottom)}" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="${bottom ? 0 : 1}"/></linearGradient>` +
      `<mask id="${gx}m"><rect x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" fill="url(#${gy})"/></mask>` +
      `<mask id="${m}"><rect x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" fill="url(#${gx})" mask="url(#${gx}m)"/></mask></defs>`,
  };
};

// Columns of the inscription, right to left, then the signature and a small seal.
function inscription(xRight, top, { size = 14, gap = 1.2, step = 22 } = {}) {
  const cols = cfg.masthead.inscription.columns;
  let out = '';
  cols.forEach((c, i) => {
    out += rise(0.6 + i * 0.35, `<path class="f-ink" opacity=".86" d="${T.column(xRight - i * step, top, c, { size, gap })}"/>`);
  });
  const signX = xRight - cols.length * step + 2;
  const sign = `${ganzhi}${season}录旧句`;
  const signTop = top + size * gap * 3.2;
  out += rise(1.8, `<path class="f-muted" d="${T.column(signX, signTop, sign, { size: size * 0.74, gap: 1.12 })}"/>`);
  const s = seal(signX - 6.5, signTop + [...sign].length * size * 0.74 * 1.12 + 6, ['涂'], { size: 9, pad: 2.5, rotate: 0 });
  out += rise(2.1, s.svg);
  return out;
}

// ---------- staff ----------
// Treble staff: lines are E4 G4 B4 D5 F5 from the bottom; one step is half a staff space.
// Clef and noteheads come from Bravura, engraved to SMuFL proportions.
const STEPS = { C4: -2, D4: -1, E4: 0, F4: 1, G4: 2, A4: 3, B4: 4, C5: 5, D5: 6, E5: 7, F5: 8 };
const G_CLEF = 0xe050, WHOLE = 0xe0a2, BLACK = 0xe0a4;
function staff(x0, x1, bottom, gap = 6, opacity = 1) {
  let out = '';
  for (let i = 0; i < 5; i++) out += hline(x0, x1, bottom - i * gap, 'muted', { sw: r1(gap * 0.11), opacity: r1(0.55 * opacity) });
  return out;
}
const noteY = (name, bottom, gap = 6) => bottom - STEPS[name] * (gap / 2);
const clef = (x, bottom, gap, cls = 'ink', opacity = 0.8) =>
  `<path class="f-${cls}" opacity="${opacity}" d="${T.music(x, bottom - gap, G_CLEF, { space: gap }).d}"/>`;
// Ledger lines for notes below the staff, a little wider than the head.
function ledgers(x, w, name, bottom, gap) {
  let out = '';
  for (let s = -2; s >= STEPS[name]; s -= 2) out += hline(x - gap * 0.3, x + w + gap * 0.3, bottom - s * (gap / 2), 'muted', { sw: r1(gap * 0.16) });
  return out;
}
// x is the left edge of the notehead.
function note(x, name, bottom, { gap = 6, whole = false, cls = 'ink' } = {}) {
  const y = noteY(name, bottom, gap);
  const head = T.music(x, y, whole ? WHOLE : BLACK, { space: gap });
  let out = ledgers(x, head.width, name, bottom, gap) + `<path class="f-${cls}" d="${head.d}"/>`;
  if (!whole) {
    const down = STEPS[name] >= 4, sw = gap * 0.12;
    const sx = down ? x + sw / 2 : x + head.width - sw / 2;
    out += `<line x1="${r1(sx)}" x2="${r1(sx)}" y1="${r1(y + (down ? 0.17 : -0.17) * gap)}" y2="${r1(down ? y + gap * 3.5 : y - gap * 3.5)}" class="s-${cls}" stroke-width="${r1(sw)}"/>`;
  }
  return out;
}

// ---------- pieces ----------
// Phone pieces are drawn 360 wide: GitHub's README column on a 390px phone is about 308px, so they
// are shown at roughly 0.85×, which keeps 12px text readable. Wide pieces are drawn 900 wide for the
// 846px column on desktop.
const NARROW = 360;
// Medium windows and tablets (601–1159px wide) get the stacked layout drawn 520 wide: GitHub's README
// column there is about 400–725px, so it shows at roughly 0.77–1.4× instead of shrinking the 900-wide
// pieces to under half size.
const MID = 520;
// Wide chip lines are 713px; GitHub's README column reaches that at about 1147px windows (column ≈ window − 434).
const MID_QUERY = '(max-width: 1159px)';
const stacked = (mode) => mode === 'narrow' || mode === 'mid';
const canvas = (mode) => (mode === 'narrow' ? NARROW : mode === 'mid' ? MID : 900);
const M = cfg.masthead;

function mastheadPainting(x0, x1, y0, y1, narrow) {
  const w = x1 - x0;
  // On phones the inscription takes the left third, so the hills start after it instead of behind it.
  const at = narrow ? (f) => x0 + w * (0.36 + f * 0.64) : (f) => x0 + w * f;
  const fm = fadeMask(x0, x1, y0, y1, { left: narrow ? 30 : 70, right: narrow ? 0 : 10, bottom: 26 });
  const water = y1 - 40;
  let land = orb(r1(at(0.82)), y0 + (narrow ? 46 : 62), narrow ? 16 : 19);
  land += birds([[r1(at(0.5)), y0 + 92, 1], [r1(at(0.535)), y0 + 84, 0.8], [r1(at(0.565)), y0 + 98, 0.65]]);
  land += `<g class="fade" style="animation-delay:.1s">${mountain(ridge(at(0.2), x1, water - 44, (water - y0) * 0.62, 7, { peaks: 3 }), water, 'm1')}</g>`;
  land += mist(r1(at(0.62)), water - 46, w * 0.42, 16, 4);
  land += `<g class="fade" style="animation-delay:.5s">${mountain(ridge(at(0.34), x1, water - 20, (water - y0) * 0.42, 21, { peaks: 3 }), water, 'm2')}</g>`;
  land += mist(r1(at(0.75)), water - 16, w * 0.36, 11, 11);
  land += `<g class="fade" style="animation-delay:.9s">${mountain(ridge(at(0.56), x1 + 10, water + 2, (water - y0) * 0.26, 5, { peaks: 2 }), water + 6, 'm3', { outline: true })}</g>`;
  land += `<g class="fade" style="animation-delay:1.3s">${ripples(at(0.25), x1, water + 10, 4, 3)}${boat(r1(at(0.47)), water + 12, narrow ? 0.9 : 1)}</g>`;
  const ins = narrow ? inscription(x0 + 104, y0 + 26, { size: 13, step: 20 }) : inscription(at(0.215), y0 + 30);
  return `${fm.def}<g mask="url(#${fm.id})">${land}</g>${ins}`;
}

function mastheadText(x, top, narrow) {
  const nameSize = narrow ? 66 : 88;
  let out = '', y = top;
  out += rise(0, text(x + 2, y, M.eyebrow, { size: narrow ? 12 : 13, fill: 'muted', spacing: 3 }));
  y += narrow ? 72 : 88;
  const nameW = tw(M.name, nameSize, 'italic');
  out += rise(0.15, text(x - 2, y, M.name, { size: nameSize, face: 'italic' }));
  const s = seal(x + nameW + 12, y - nameSize * 0.66, ['涂鸦'], { size: narrow ? 14 : 16, pad: 5 });
  out += rise(0.9, s.svg);
  // A single tapered brush stroke under the name, revealed as if being drawn.
  const by = y + (narrow ? 14 : 18), bw = nameW * 0.98, t0 = narrow ? 2.6 : 3.4;
  const bx = (f) => r1(x + 2 + bw * f);
  const stroke = `M${bx(0)} ${r1(by + 1)}C${bx(0.3)} ${r1(by - 2 - t0 * 0.6)} ${bx(0.7)} ${r1(by + 2 - t0 * 0.5)} ${bx(1)} ${r1(by - 2.4)}` +
    `C${bx(0.7)} ${r1(by + 2 + t0 * 0.35)} ${bx(0.3)} ${r1(by - 2 + t0 * 0.55)} ${bx(0)} ${r1(by + 1)}Z`;
  const bm = id('bm');
  out += `<defs><mask id="${bm}"><path class="draw" pathLength="1" style="animation-delay:.5s" fill="none" stroke="#fff" stroke-width="14" stroke-linecap="round" d="M${bx(-0.02)} ${by}H${bx(1.03)}"/></mask></defs>` +
    `<path class="f-ink" opacity=".82" filter="url(#brush)" mask="url(#${bm})" d="${stroke}"/>`;
  y = by + (narrow ? 40 : 44);
  out += rise(0.35, text(x, y, M.taglineZh, { size: narrow ? 18 : 21, spacing: 1 }));
  y += narrow ? 26 : 30;
  out += rise(0.45, text(x, y, M.taglineEn, { size: narrow ? 14 : 15.5, face: 'italic', fill: 'sub' }));
  y += narrow ? 30 : 34;
  out += rise(0.55, hline(x, x + 36, y - 6, 'seal', { sw: 1.4 }));
  y += narrow ? 22 : 24;
  const lz = text(x, y, M.latelyZh, { size: narrow ? 14 : 15, fill: 'sub', spacing: 0.5 });
  const lzW = tw(M.latelyZh, narrow ? 14 : 15, 'kai', 0.5);
  out += rise(0.65, lz + `<rect class="blink f-seal" x="${r1(x + lzW + 5)}" y="${y - 13}" width="7" height="15" rx="1"/>`);
  y += narrow ? 21 : 22;
  out += rise(0.7, text(x, y, M.latelyEn, { size: narrow ? 12.5 : 13.5, face: 'italic', fill: 'muted' }));
  y += narrow ? 32 : 34;
  const site = `${cfg.site.label} ↗`;
  const siteW = tw(site, narrow ? 14 : 15, 'italic');
  out += rise(0.8, text(x, y, site, { size: narrow ? 14 : 15, face: 'italic', fill: 'seal' }) +
    text(x + siteW + 14, y, `·  ${M.stack}`, { size: narrow ? 13 : 14, face: 'italic', fill: 'muted' }));
  return { svg: out, bottom: y };
}

function masthead(mode) {
  const title = `${M.name} — ${M.taglineZh} ${M.taglineEn}`;
  if (stacked(mode)) {
    const W = canvas(mode);
    const paint = mastheadPainting(0, W, 0, 236, true);
    const t = mastheadText(16, 262, true);
    return svg(mode, W, t.bottom + 26, title, paint + t.svg);
  }
  const t = mastheadText(36, 52, false);
  return svg(mode, 900, 352, title, mastheadPainting(450, 900, 6, 346, false) + t.svg);
}

function worksHead(mode) {
  const W = cfg.works;
  const narrow = stacked(mode);
  const width = canvas(mode), x = narrow ? 16 : 36;
  let out = '';
  const zhSize = narrow ? 26 : 30;
  out += rise(0, text(x, 62, W.zh, { size: zhSize, spacing: 4 }));
  out += rise(0.1, text(x + tw(W.zh, zhSize, 'kai', 4) + (narrow ? 10 : 16), 61, W.en, { size: narrow ? 13 : 16, face: 'italic', fill: 'muted' }));
  out += rise(0.2, text(x, 94, W.lineZh, { size: narrow ? 13 : 14, fill: 'sub', spacing: 1 }));
  // The four works, sounded together: a C major chord (C E G C) in one bar, closed by a final barline.
  const s1 = width - (narrow ? 16 : 36), s0 = s1 - (narrow ? 128 : 300), bottom = 82, gap = narrow ? 7 : 8;
  const fm = fadeMask(s0, s1 + 2, 20, 118, { left: narrow ? 28 : 110 });
  const cx = s1 - (narrow ? 38 : 58), clefX = s1 - (narrow ? 100 : 150);
  const chord = ['C4', 'E4', 'G4', 'C5'].map((n, i) => rise(0.5 + i * 0.18, note(cx, n, bottom, { gap, whole: true, cls: n === 'C5' ? 'seal' : 'ink' }))).join('');
  out += `${fm.def}<g mask="url(#${fm.id})">${staff(s0, s1, bottom, gap)}</g>` + rise(0.3, clef(clefX, bottom, gap)) +
    `<line x1="${r1(s1 - gap * 0.9)}" x2="${r1(s1 - gap * 0.9)}" y1="${bottom - gap * 4}" y2="${bottom}" class="s-muted" stroke-width="${r1(gap * 0.16)}" opacity=".8"/>` +
    `<line x1="${r1(s1 - gap * 0.25)}" x2="${r1(s1 - gap * 0.25)}" y1="${bottom - gap * 4}" y2="${bottom}" class="s-muted" stroke-width="${r1(gap * 0.5)}" opacity=".8"/>` + chord;
  return svg(mode, width, 124, `${W.zh} · ${W.en}`, out);
}

function work(item, i, mode) {
  const narrow = stacked(mode);
  const name = item.repo.split('/')[1];
  const title = `${item.repo}: ${item.zh} ${item.en}`;
  const width = canvas(mode);
  const right = width - (narrow ? 16 : 36);
  const gap = 5, sx0 = narrow ? 12 : 30, sx1 = narrow ? 54 : 96, x = narrow ? 64 : 118, bottom = 56;
  let out = staff(sx0, sx1, bottom, gap, 0.9) + clef(sx0 + 2, bottom, gap, 'muted', 0.75) +
    `<line x1="${sx1}" x2="${sx1}" y1="${bottom - gap * 4}" y2="${bottom}" class="s-muted" stroke-width="${r1(gap * 0.16)}" opacity=".5"/>`;
  out += rise(0.15 + i * 0.08, note(sx1 - (narrow ? 15 : 19), item.note, bottom, { gap, cls: i === 0 ? 'seal' : 'ink' }));
  const nameSize = narrow ? 23 : 27;
  out += rise(0.05, text(x, 44, name, { size: nameSize, face: 'serif' }));
  const langSize = narrow ? 13 : 14;
  const langW = tw(item.lang, langSize, 'italic');
  out += rise(0.1, text(right, 44, item.lang, { size: langSize, face: 'italic', fill: 'muted', anchor: 'end' }));
  // Dotted leader between name and language, like a table of contents.
  const d0 = x + tw(name, nameSize, 'serif') + 14, d1 = right - langW - 12;
  let dots = '';
  for (let dx = d0; dx <= d1; dx += 7) dots += `<circle cx="${r1(dx)}" cy="39.5" r=".9"/>`;
  out += rise(0.1, `<g class="f-muted" opacity=".7">${dots}</g>`);

  const zhSize = narrow ? 14.5 : 15, enSize = narrow ? 12.5 : 13.5;
  let y = 72, h;
  if (!narrow) {
    const asideW = item.aside ? tw(item.aside, 13, 'kai', 1) + 30 : 0;
    const zh = T.wrap(item.zh, { size: zhSize, max: right - x - asideW })[0];
    out += rise(0.2, text(x, y, zh, { size: zhSize, fill: 'sub' }));
    if (item.aside) {
      out += rise(0.35, `<circle class="f-seal" cx="${r1(right - asideW + 18)}" cy="${y - 4.5}" r="2"/>` +
        text(right, y, item.aside, { size: 13, fill: 'seal', anchor: 'end', spacing: 1 }));
    }
    out += rise(0.25, text(x, y + 21, item.en, { size: enSize, face: 'italic', fill: 'muted' }));
    h = 112;
  } else {
    for (const l of T.wrap(item.zh, { size: zhSize, max: right - x })) { out += rise(0.2, text(x, y, l, { size: zhSize, fill: 'sub' })); y += 21; }
    for (const l of T.wrap(item.en, { size: enSize, face: 'italic', max: right - x })) { out += rise(0.25, text(x, y, l, { size: enSize, face: 'italic', fill: 'muted' })); y += 18; }
    if (item.aside) {
      y += 4;
      out += rise(0.35, `<circle class="f-seal" cx="${x + 2}" cy="${y - 4.5}" r="2"/>` + text(x + 10, y, item.aside, { size: 12.5, fill: 'seal', spacing: 1 }));
      y += 4;
    }
    h = Math.max(96, y + 16);
  }
  out += hline(x, right, h - 6, 'line', { opacity: 0.8 });
  return svg(mode, width, h, title, out);
}

// The "other tunes" and "played along" groups. Each row of chips starts with a small square seal
// holding one character of the group's name, so the two seals of a group stack like a pair of
// linked seals and every seal sits exactly in its row at any width; wide and medium pages add one
// English word beside each seal ("other" / "tunes").
// Wide pages show the two groups side by side, two rows each; medium windows and phones stack them.
// The README cannot change its markup by width, so it carries both arrangements: every image has a
// version per layout, and an image that does not belong to a layout is an empty 0×0 SVG there.
// Images in a row touch (no whitespace between them), so the gaps are part of the images.
const EMPTY = '<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0"/>\n';
const WIDE_ONLY = new Set(['light', 'dark']);
const SEAL_X = { light: 0, dark: 0, mid: 0, narrow: 0 }; // the block is centred, so no indent
const chipW = (name, mode) => {
  const face = /[^\x00-\x7f]/.test(name) ? 'kai' : 'serif';
  return Math.ceil(tw(name, face === 'kai' ? 13 : 14.5, face) + (mode === 'narrow' ? 20 : 24));
};
const CHIP_GAP = (mode) => (mode === 'narrow' ? 5 : 6);
// Every image in a chip line is ROW tall and top-aligned (align="top"), so lines sit exactly ROW
// apart with no gap between them; that lets the two halves of a seal meet into one block.
// `lift` adds room above a whole line: on stacked layouts it separates the second group.
const ROW = 34, PILL_Y = 5.5, PILL_H = 23;
function chip(name, mode, { lift = 0 } = {}) {
  const face = /[^\x00-\x7f]/.test(name) ? 'kai' : 'serif';
  const size = face === 'kai' ? 13 : 14.5;
  // Slightly tighter on phones, so a row still fits beside its seal on a 320px screen.
  const w = chipW(name, mode), y = lift + PILL_Y;
  return svg(mode, w + CHIP_GAP(mode), ROW + lift, name,
    `<rect x=".5" y="${y}" width="${w - 1}" height="${PILL_H}" rx="11.5" class="f-paper s-line"/>` +
    text(w / 2, y + 16.5, name, { size, face, fill: 'sub', anchor: 'middle' }), { page: false });
}
// One half of a two-character seal: the top half runs from the first pill's top to the bottom of
// its line, the bottom half from the top of its line to the second pill's bottom, so together they
// read as one seal. An English word sits beside each half on wide and medium pages.
// `wordW` is the widest word in all groups, so every row's chips start together.
function sealPiece(ch, word, wordW, mode, half, { lift = 0 } = {}) {
  const x = SEAL_X[mode], w = 25, r = 3;
  const top = half === 0 ? lift + PILL_Y : 0, bottom = half === 0 ? lift + ROW : PILL_Y + PILL_H;
  const d = half === 0
    ? `M${x} ${bottom}V${top + r}Q${x} ${top} ${x + r} ${top}H${x + w - r}Q${x + w} ${top} ${x + w} ${top + r}V${bottom}Z`
    : `M${x} ${top}V${bottom - r}Q${x} ${bottom} ${x + r} ${bottom}H${x + w - r}Q${x + w} ${bottom} ${x + w} ${bottom - r}V${top}Z`;
  const cy = lift + PILL_Y + PILL_H / 2 + (half === 0 ? 2 : -2); // nudged toward the seal's middle
  let body = `<path class="f-seal" d="${d}"/>` + text(x + w / 2, cy + 5.2, ch, { size: 14.5, fill: 'paper', anchor: 'middle' });
  let width = x + w + 10;
  if (mode !== 'narrow') {
    body += text(x + w + 6, lift + PILL_Y + 16, word, { size: 11, face: 'italic', fill: 'muted', spacing: 0.3 });
    width = x + w + 6 + wordW + 14;
  }
  return svg(mode, Math.ceil(width), ROW + lift, `${ch} ${word}`, body, { page: false });
}
const spacer = (w, mode) => svg(mode, Math.max(0, Math.round(w)), ROW, '', '', { page: false });

function colophon(mode) {
  const C = cfg.colophon;
  const narrow = stacked(mode);
  const W = canvas(mode), cx = W / 2;
  const size = narrow ? 18 : 22, spacing = narrow ? 1.5 : 2.5;
  const lines = narrow ? C.lines.flatMap((l) => T.wrap(l, { size, max: W - 40 })) : C.lines;
  // Wide pages already have two empty lines (42px) above, left by the stacked chip rows.
  let out = '', y = narrow ? 40 : 10;
  out += rise(0, hline(cx - 46, cx - 10, y, 'muted', { opacity: 0.6 }) + `<circle cx="${cx}" cy="${y}" r="2.2" class="f-seal"/>` + hline(cx + 10, cx + 46, y, 'muted', { opacity: 0.6 }));
  y += narrow ? 48 : 58;
  lines.forEach((l, i) => { out += rise(0.2 + i * 0.25, text(cx, y, l, { size, anchor: 'middle', spacing })); y += narrow ? 32 : 40; });
  y += 2;
  const srcSize = narrow ? 12.5 : 13.5;
  const srcW = tw(`— ${C.source}`, srcSize, 'kai', 1);
  out += rise(0.8, text(cx - 16, y, `— ${C.source}`, { size: srcSize, fill: 'muted', anchor: 'middle', spacing: 1 }));
  const sealed = seal(r1(cx - 16 + srcW / 2 + 10), y - 26, ['涂鸦'], { size: 11, pad: 3, rotate: 4 });
  out += rise(1.1, sealed.svg);
  y += narrow ? 30 : 34;
  out += rise(1, text(cx, y, `${C.caption}  ·  ${cfg.since} — ${here.year}`, { size: 11, face: 'serif', fill: 'muted', anchor: 'middle', spacing: 3 }));
  // Far hills along the bottom, fading out at both ends.
  const top = y - 4, foot = top + (narrow ? 72 : 96);
  const fm = fadeMask(0, W, top - 40, foot, { left: W * 0.3, right: W * 0.3, bottom: 10 });
  let hills = mountain(ridge(-20, W + 20, foot - 6, foot - top - 6, 33, { peaks: narrow ? 3 : 5 }), foot, 'm1', { density: 0.9 });
  hills += mountain(ridge(W * 0.12, W * 0.88, foot, (foot - top) * 0.5, 12, { peaks: narrow ? 2 : 4 }), foot, 'm2', { density: 0.85 });
  hills += boat(r1(W * 0.56), foot - 4, narrow ? 0.7 : 0.8);
  out += `${fm.def}<g mask="url(#${fm.id})" class="fade" style="animation-delay:.6s">${hills}</g>`;
  return svg(mode, W, foot, `${C.lines.join('')} — ${C.source}`, out);
}

// ---------- output ----------
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9_.-]/g, '-');
const site = cfg.site.url;
const pieces = [
  { name: 'masthead', href: site, alt: `${M.name} — ${M.taglineZh} ${M.taglineEn}`, render: masthead },
  { name: 'works', alt: `${cfg.works.zh} · ${cfg.works.en}`, render: worksHead, join: true },
  ...cfg.works.items.map((item, i) => ({
    name: `work-${slug(item.repo.split('/')[1])}`, href: `https://github.com/${item.repo}`, alt: `${item.repo}: ${item.en}`,
    render: (mode) => work(item, i, mode), join: true,
  })),
];
// Each item renders per mode; `only` limits it to the wide or the stacked layouts.
const item = (name, render, extra = {}) => ({ name, render, ...extra });
const only = (which, render) => (mode) => ((which === 'wide') === WIDE_ONLY.has(mode) ? render(mode) : EMPTY);
const groups = [['t', cfg.tunes], ['e', cfg.ensemble]].map(([k, g]) => ({
  k, g, words: g.en.split(' '), rows: [g.items.slice(0, g.rows[0]), g.items.slice(g.rows[0])],
}));
const wordW = Math.max(...groups.flatMap(({ words }) => words.map((w) => tw(w, 11, 'italic', 0.3))));
const chipItem = (k, it, suffix = '', which, opts) => {
  const render = (mode) => chip(it.name, mode, opts);
  return item(`chip-${k}-${slug(it.name === '全部' ? 'all' : it.name)}${suffix}`, which ? only(which, render) : render, { href: it.href, alt: it.name });
};
const sealItem = (k, g, r, suffix = '', which, opts) => {
  const render = (mode) => sealPiece([...g.label][r], g.en.split(' ')[r] || '', wordW, mode, r, opts);
  return item(`seal-${k}-${r}${suffix}`, which ? only(which, render) : render, { alt: r ? '' : `${g.label} · ${g.en}` });
};
// Wide: the first group's rows are padded to the same width before the second group starts.
const rowW = (rowItems, mode) => rowItems.reduce((w, it) => w + chipW(it.name, mode) + CHIP_GAP(mode), 0);
const [tunes, ensemble] = groups;
const tunesMax = Math.max(...tunes.rows.map((r) => rowW(r, 'light')));
const GROUP_GAP = 36;
const chipLines = [0, 1].map((r) => [
  sealItem('t', tunes.g, r),
  ...tunes.rows[r].map((it) => chipItem('t', it)),
  item(`gap-${r}`, only('wide', (mode) => spacer(tunesMax - rowW(tunes.rows[r], mode) + GROUP_GAP, mode)), { alt: '' }),
  sealItem('e', ensemble.g, r, '', 'wide'),
  ...ensemble.rows[r].map((it) => chipItem('e', it, '', 'wide')),
]).concat([0, 1].map((r) => [
  sealItem('e', ensemble.g, r, '-s', 'stacked', { lift: r ? 0 : 16 }),
  ...ensemble.rows[r].map((it) => chipItem('e', it, '-s', 'stacked', { lift: r ? 0 : 16 })),
]));
// The block is centred (<p align="center">) and each line is centred on its own, so every line is
// padded at its end to the widest line of its layout; then all lines share one left edge.
// Lines that are empty in a layout stay empty.
const svgW = (svgText) => Number(/width="([\d.]+)"/.exec(svgText)[1]);
chipLines.forEach((line, i) => line.push(item(`pad-${i}`, (mode) => {
  const width = (l) => l.filter((p) => !p.name.startsWith('pad-')).reduce((w, p) => w + svgW(p.render(mode)), 0);
  const own = width(line), max = Math.max(...chipLines.map(width));
  return own ? spacer(max - own, mode) : EMPTY;
}, { alt: '' })));

const tail = { name: 'colophon', href: site, alt: `${cfg.colophon.lines.join('')} — ${cfg.colophon.source}`, render: colophon };

const assets = new URL('assets/', root);
for (const f of await readdir(assets)) if (f.endsWith('.svg')) await rm(new URL(f, assets));
for (const p of [...pieces, tail]) for (const mode of ['light', 'dark', 'narrow', 'mid']) await writeFile(new URL(`${p.name}-${mode}.svg`, assets), p.render(mode));
for (const p of chipLines.flat()) for (const mode of ['light', 'dark', 'narrow', 'mid']) await writeFile(new URL(`${p.name}-${mode}.svg`, assets), p.render(mode));

const CDN = `https://raw.githubusercontent.com/${cfg.user}/${cfg.user}/main/assets`;
const wrapLink = (href, inner) => (href ? `<a href="${esc(href)}">${inner}</a>` : inner);
const pic = (p, base) => wrapLink(p.href, `<picture><source media="(max-width: 600px)" srcset="${base}/${p.name}-narrow.svg">` +
  `<source media="${MID_QUERY}" srcset="${base}/${p.name}-mid.svg">` +
  `<source media="(prefers-color-scheme: dark)" srcset="${base}/${p.name}-dark.svg"><img src="${base}/${p.name}-light.svg" alt="${esc(p.alt)}" width="100%"></picture>`);
// Inline pieces use their intrinsic size, so an empty version takes no room.
const inlinePic = (p, base) => wrapLink(p.href, `<picture><source media="(max-width: 600px)" srcset="${base}/${p.name}-narrow.svg">` +
  `<source media="${MID_QUERY}" srcset="${base}/${p.name}-mid.svg">` +
  `<source media="(prefers-color-scheme: dark)" srcset="${base}/${p.name}-dark.svg"><img src="${base}/${p.name}-light.svg" alt="${esc(p.alt)}" align="top"></picture>`);
const page = (base) => [
  `<p>\n  ${pic(pieces[0], base)}\n</p>`,
  `<p>\n${pieces.filter((p) => p.join).map((p) => `  ${pic(p, base)}`).join('\n')}\n</p>`,
  // Wide pages leave the last two lines (the stacked second group) empty; the colophon starts higher there to make up for it.
  `<p align="center">\n${chipLines.map((line) => line.map((p) => inlinePic(p, base)).join('')).join('<br>\n')}\n</p>`,
  `<p>\n  ${pic(tail, base)}\n</p>`,
].join('\n\n');

await writeFile(new URL('README.md', root), `<!-- Generated by scripts/render.mjs from data/config.json. Edit the config, not this file. -->\n\n${page(CDN)}\n`);

// Local preview that mimics GitHub's light/dark themes and the phone width.
const preview = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>keakon · profile preview</title><style>
body{margin:0;background:#f6f8fa;font:14px -apple-system,sans-serif;color:#1f2328}body.dark{background:#010409;color:#f0f6fc}
.bar{position:sticky;top:0;display:flex;gap:8px;padding:10px 16px;background:inherit;border-bottom:1px solid #d1d9e0;z-index:2}
button{font:inherit;padding:4px 12px;border:1px solid #d1d9e0;border-radius:6px;background:#fff;cursor:pointer}
.shell{max-width:896px;margin:24px auto;padding:32px;background:#fff;border:1px solid #d1d9e0;border-radius:6px}
.dark .shell{background:#0d1117;border-color:#30363d}.shell.narrow{max-width:308px;padding:16px}.shell.mid{max-width:560px;padding:24px}
.shell p{margin:0 0 16px}.shell img{max-width:100%}.shell img[align=left]{padding-right:20px}
</style></head><body><div class="bar"><button data-t="light">浅色</button><button data-t="dark">深色</button><button data-w="wide">宽屏</button><button data-w="mid">中屏</button><button data-w="narrow">手机</button></div>
<div class="shell" id="s">${page('assets')}</div><script>
const s=document.getElementById('s');
function apply(){const dark=document.body.classList.contains('dark'),w=s.classList.contains('narrow')?'narrow':s.classList.contains('mid')?'mid':'';
for(const p of s.querySelectorAll('picture')){const img=p.querySelector('img');if(!p.dataset.has)p.dataset.has=[...p.querySelectorAll('source')].map(x=>(x.srcset.match(/-(narrow|mid)\\.svg$/)||[])[1]).filter(Boolean).join(' ');
p.querySelectorAll('source').forEach(x=>x.remove());const v=w&&p.dataset.has.split(' ').includes(w)?w:dark?'dark':'light';img.src=img.src.replace(/-(light|dark|narrow|mid)\\.svg$/,'-'+v+'.svg')}}
apply();
document.querySelectorAll('[data-t]').forEach(b=>b.onclick=()=>{document.body.classList.toggle('dark',b.dataset.t==='dark');apply()});
document.querySelectorAll('[data-w]').forEach(b=>b.onclick=()=>{s.classList.toggle('narrow',b.dataset.w==='narrow');s.classList.toggle('mid',b.dataset.w==='mid');apply()});
</script></body></html>
`;
await writeFile(new URL('preview.html', root), preview);
console.log('rendered README.md, preview.html and assets/');
