// Sets text as SVG outlines, so the page looks the same whatever fonts a visitor has installed.
// Latin: EB Garamond (regular, italic). Chinese, and Latin inside Chinese lines: LXGW WenKai.
// Music: Bravura (SMuFL), for the clef and noteheads.
// All four are under the SIL Open Font License; they are downloaded into .cache/fonts on first use.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import opentype from 'opentype.js';

const root = new URL('..', import.meta.url);
// Pinned, so a re-render in CI draws the same outlines as a local one.
const GARAMOND = 'https://raw.githubusercontent.com/google/fonts/f8c1d3d6cc75e30d77130bdcbfbff27e3b6233fe/ofl/ebgaramond';
const SOURCES = {
  serif: { file: 'EBGaramond.ttf', url: `${GARAMOND}/EBGaramond%5Bwght%5D.ttf` },
  italic: { file: 'EBGaramond-Italic.ttf', url: `${GARAMOND}/EBGaramond-Italic%5Bwght%5D.ttf` },
  kai: { file: 'LXGWWenKai-Regular.ttf', url: 'https://github.com/lxgw/LxgwWenKai/releases/download/v1.530/LXGWWenKai-Regular.ttf' },
  music: { file: 'Bravura.otf', url: 'https://github.com/steinbergmedia/bravura/raw/bravura-1.482/redist/otf/Bravura.otf' },
};

const dir = new URL('.cache/fonts/', root);
await mkdir(dir, { recursive: true });
const fonts = {};
for (const [name, { file, url }] of Object.entries(SOURCES)) {
  const path = new URL(file, dir);
  if (!existsSync(path)) {
    console.log(`fonts: downloading ${file}`);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
    await writeFile(path, Buffer.from(await res.arrayBuffer()));
  }
  const data = await readFile(path);
  fonts[name] = opentype.parse(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
}

const has = (font, ch) => font.charToGlyph(ch)?.index > 0;
// Latin faces fall back to Kai for characters they lack, and the other way round.
const pick = (face, ch) => {
  const want = fonts[face];
  if (has(want, ch)) return want;
  return face === 'kai' ? fonts.serif : fonts.kai;
};

// Relative commands on a 0.1px grid, with numbers packed the way SVG minifiers do ("l.5-1.2").
const q = (v) => Math.round(v * 10);
const num = (n) => {
  const s = String(n / 10);
  return s.replace(/^(-?)0\./, '$1.');
};
function pack(ns) {
  let out = '', last = '';
  for (const n of ns) {
    const s = num(n);
    const glue = !out || s.startsWith('-') || (s.startsWith('.') && last.includes('.'));
    out += glue ? s : ` ${s}`;
    last = s;
  }
  return out;
}
function serialize(commands) {
  let d = '', px = 0, py = 0, sx = 0, sy = 0, first = true, prev = '';
  for (const c of commands) {
    if (c.type === 'Z') { d += 'z'; px = sx; py = sy; prev = 'z'; continue; }
    const pts = c.type === 'C' ? [c.x1, c.y1, c.x2, c.y2, c.x, c.y] : c.type === 'Q' ? [c.x1, c.y1, c.x, c.y] : [c.x, c.y];
    const g = pts.map(q);
    const rel = g.map((v, i) => v - (i % 2 ? py : px));
    if (c.type === 'M' && first) { d += `M${pack(g)}`; first = false; } // absolute start keeps the first number short
    else if (c.type === 'L' && rel[0] === 0 && rel[1] === 0) continue;
    else {
      const cmd = c.type.toLowerCase();
      const body = pack(rel);
      // A repeated command letter can be left out; the next number then needs a separator.
      d += cmd === prev && cmd !== 'm' ? (body.startsWith('-') ? body : ` ${body}`) : cmd + body;
      prev = cmd;
    }
    px = g.at(-2); py = g.at(-1);
    if (c.type === 'M') { sx = px; sy = py; }
  }
  return d;
}

function glyphs(str, face) {
  return [...String(str)].map((ch) => {
    const font = pick(face, ch);
    return { ch, font, glyph: font.charToGlyph(ch) };
  });
}

export function width(str, { size, face = 'kai', spacing = 0 }) {
  const gs = glyphs(str, face);
  let w = 0;
  gs.forEach((g, i) => {
    w += (g.glyph.advanceWidth / g.font.unitsPerEm) * size;
    const next = gs[i + 1];
    if (next && next.font === g.font) w += (g.font.getKerningValue(g.glyph, next.glyph) / g.font.unitsPerEm) * size;
    if (next) w += spacing;
  });
  return w;
}

// Path data for a line of text; anchor is start, middle or end.
export function line(x, y, str, { size, face = 'kai', spacing = 0, anchor = 'start' }) {
  const gs = glyphs(str, face);
  const w = width(str, { size, face, spacing });
  let pen = anchor === 'end' ? x - w : anchor === 'middle' ? x - w / 2 : x;
  let d = '';
  gs.forEach((g, i) => {
    d += serialize(g.glyph.getPath(pen, y, size).commands);
    pen += (g.glyph.advanceWidth / g.font.unitsPerEm) * size;
    const next = gs[i + 1];
    if (next && next.font === g.font) pen += (g.font.getKerningValue(g.glyph, next.glyph) / g.font.unitsPerEm) * size;
    pen += spacing;
  });
  return { d, width: w };
}

// Top-to-bottom column of Chinese characters centred on x; y is the top of the first character.
export function column(x, y, str, { size, gap = 1.18, face = 'kai' }) {
  let d = '';
  [...String(str)].forEach((ch, i) => {
    const font = pick(face, ch);
    const glyph = font.charToGlyph(ch);
    const adv = (glyph.advanceWidth / font.unitsPerEm) * size;
    d += serialize(glyph.getPath(x - adv / 2, y + size * 0.88 + i * size * gap, size).commands);
  });
  return d;
}

// Greedy wrap by measured width; keeps closing punctuation off the start of a line.
export function wrap(str, { size, face = 'kai', max }) {
  const tokens = String(str).match(/[\u2e80-\u9fff\uff00-\uffef\u3000-\u303f]|[^ \u2e80-\u9fff\uff00-\uffef\u3000-\u303f]+| +/g) || [];
  const closing = /^[，。；：、！？）》」]$/;
  const lines = [];
  let cur = '';
  for (const t of tokens) {
    if (!cur || closing.test(t) || width((cur + t).trimEnd(), { size, face }) <= max) { cur += t; continue; }
    lines.push(cur.trim());
    cur = t.trimStart();
  }
  if (cur.trim()) lines.push(cur.trim());
  return lines;
}

// One SMuFL glyph. In SMuFL an em is four staff spaces and y = 0 is the glyph's reference line
// (the G line for a treble clef, the centre of a notehead), so pass size = 4 × staff space.
export function music(x, y, codepoint, { space }) {
  const glyph = fonts.music.charToGlyph(String.fromCodePoint(codepoint));
  return {
    d: serialize(glyph.getPath(x, y, space * 4).commands),
    width: (glyph.advanceWidth / fonts.music.unitsPerEm) * space * 4,
  };
}
