// Simple annotation layer: group boxes (labelled frames to cluster sections)
// and sticky notes (free text). Colours are fixed so they read on both themes.

export const NOTE_COLORS = {
  yellow: { fill: '#ffe49c', text: '#3a3320' },
  blue:   { fill: '#bcd9ff', text: '#1f2f45' },
  green:  { fill: '#c4f0d0', text: '#1d3a28' },
  pink:   { fill: '#ffc9d8', text: '#46202e' },
};

export const GROUP_COLORS = {
  blue:   '#5aa7ff',
  green:  '#4ec9b0',
  amber:  '#f5b14a',
  purple: '#b488ff',
};

export const NOTE_ORDER = ['yellow', 'blue', 'green', 'pink'];

// A note can also use any colour, stored as a hex code like "#e05a9b" (as a
// group can). The note is drawn in a light tint of that colour's hue with dark
// text of the same hue, so it reads the same on the light and dark themes:
// fill at 84% lightness, header strip at 78%, text at 18%.
export function noteColors(color) {
  const base = NOTE_COLORS[color];
  if (base) return { ...base, header: mixHex(base.fill, base.text, 0.12) };
  if (!isHexColor(color)) return noteColors('yellow');
  const [h, s] = hexToHsl(color);
  return {
    fill: hslToHex(h, s, 0.84),
    header: hslToHex(h, s, 0.78),
    text: hslToHex(h, Math.min(s, 0.5), 0.18),
  };
}

// The colour a note's "any colour" dot and the colour picker start from: the
// chosen hex, or the fill of a named colour.
export const noteColorValue = (color) => (isHexColor(color) ? color.toLowerCase() : noteColors(color).fill);

function hexToHsl(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
function hslToHex(h, s, l) {
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))));
  return '#' + [f(0), f(8), f(4)].map((v) => v.toString(16).padStart(2, '0')).join('');
}
function mixHex(a, b, t) {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  const ch = (shift) => Math.round(((pa >> shift) & 255) * (1 - t) + ((pb >> shift) & 255) * t);
  return '#' + [16, 8, 0].map((sh) => ch(sh).toString(16).padStart(2, '0')).join('');
}

// Relative luminance and contrast ratio (WCAG), used by the tests to check
// that every note colour keeps its text readable.
export function luminance(hex) {
  const n = parseInt(hex.slice(1), 16);
  const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
}
export const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

// A sticky note's text is in world units, so a note zooms like a table: at
// 100% it is 13 px text on 17 px lines, 10 px in from the edge.
export const NOTE_FONT = 13, NOTE_LINE = 17, NOTE_PAD = 10;
// The strip at the top of a note (world units, so it zooms with the note):
// the only place a note is dragged from, as a group is dragged by its name.
export const NOTE_HEADER = 20;
const NOTE_HEADER_MIN_PX = 8;  // on screen: the strip stays grabbable far out
export const NOTE_FONT_CSS = `${NOTE_FONT}px ui-sans-serif, system-ui, sans-serif`;
const NOTE_MIN_TEXT_PX = 4;    // on screen, smaller text is drawn as faint bars

// Where each line of a note's text goes (world units): [{ text, x, y, w }],
// y being the top of the line. lines: the text already wrapped to the note's
// width less the padding, as [{ text, w }]. The text starts under the header
// strip. Lines that would start below the bottom padding are left out, as the
// note clips them.
export function noteTextLayout(note, lines) {
  const out = [];
  let y = note.y + NOTE_HEADER + NOTE_PAD;
  for (const { text, w } of lines) {
    out.push({ text, x: note.x + NOTE_PAD, y, w });
    y += NOTE_LINE;
    if (y > note.y + note.h - NOTE_PAD) break;
  }
  return out;
}

// Whether a note's text is too small to read at this zoom (drawn as bars).
export const noteTextAsBars = (scale) => NOTE_FONT * scale < NOTE_MIN_TEXT_PX;

// Whether the world point (x, y) is on a note's header strip at this zoom: the
// strip, or the top 8 screen px of the note when the strip is smaller than
// that on screen (never more than the whole note).
export function onNoteHeader(note, x, y, scale = 1) {
  const h = Math.min(note.h, Math.max(NOTE_HEADER, NOTE_HEADER_MIN_PX / scale));
  return x >= note.x && x <= note.x + note.w && y >= note.y && y <= note.y + h;
}

// Whether an annotation or table belongs to a group box: its centre is inside
// the box (the rule tables already follow). A note that belongs to a group
// moves with it.
export function centreInside(item, frame) {
  const cx = item.x + item.w / 2, cy = item.y + item.h / 2;
  return cx >= frame.x && cx <= frame.x + frame.w && cy >= frame.y && cy <= frame.y + frame.h;
}

// The sticky notes that belong to a group box (centre inside it).
export const notesInGroup = (group, annotations) =>
  annotations.filter((a) => a.type === 'note' && a !== group && centreInside(a, group));
export const GROUP_ORDER = ['blue', 'green', 'amber', 'purple'];

// A group's name. Zoomed out it keeps its on-screen size (13 px), so it stays
// readable however far out you go. A table's name is in world units (14 px at
// 100%), so it grows as you zoom in; the group's name never gets smaller on
// screen than that: it stays 1.2 times a table name's on-screen size.
export const GROUP_LABEL_PX = 13;         // screen px, zoomed out
export const TABLE_NAME_FONT = 14;        // world px (the renderer's table header font)
export const GROUP_LABEL_OVER_TABLE = 1.2;

// The group name's font size on screen (px) at this zoom.
export const groupLabelPx = (scale = 1) =>
  Math.max(GROUP_LABEL_PX, TABLE_NAME_FONT * GROUP_LABEL_OVER_TABLE * scale);

// The name's strip at this zoom, in screen px: font size, left padding, the
// text's middle (down from the box top) and the strip's height, which is also
// the height of the name's hit area. Zoomed out it is the old 13 px name, 10 px
// in, centred in a 32 px strip; a bigger name grows it in step.
export function groupLabelMetrics(scale = 1) {
  const font = groupLabelPx(scale);
  const mid = font + 3;
  return { font, pad: (10 * font) / GROUP_LABEL_PX, mid, height: mid * 2 };
}

// The chip behind a group's name (world units), for a name `textWidth` world
// units wide at this zoom. It is drawn only where a sticky note lies under the
// name, so the name, drawn above the notes, stays readable on them.
export function groupLabelChip(group, textWidth, scale = 1) {
  const m = groupLabelMetrics(scale);
  const font = m.font / scale, pad = m.pad / scale;
  return {
    x: group.x + pad / 2, y: group.y + m.mid / scale - font * 0.7,
    w: textWidth + pad, h: font * 1.4,
  };
}

// Whether a sticky note lies under a rectangle (world units).
export const noteUnder = (rect, annotations) => annotations.some((n) => n.type === 'note'
  && n.x < rect.x + rect.w && n.x + n.w > rect.x && n.y < rect.y + rect.h && n.y + n.h > rect.y);



// A group (or note) can also use any colour, stored as a hex code like "#e05a9b".
export const isHexColor = (c) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);

export function groupColor(color) {
  if (GROUP_COLORS[color]) return GROUP_COLORS[color];
  return isHexColor(color) ? color.toLowerCase() : GROUP_COLORS.blue;
}

let seq = 0;
function newId() {
  seq += 1;
  return 'a' + Date.now().toString(36) + '-' + seq.toString(36);
}

export function makeAnnotation(type, x, y) {
  if (type === 'group') {
    return { id: newId(), type: 'group', x: x - 160, y: y - 120, w: 320, h: 240, text: 'Group', color: 'blue' };
  }
  return { id: newId(), type: 'note', x: x - 90, y: y - 70, w: 180, h: 140, text: '', color: 'yellow' };
}

// tolerant normaliser for loaded/shared annotations
export function sanitizeAnnotations(arr) {
  if (!Array.isArray(arr)) return [];
  const out = [];
  for (const a of arr) {
    if (!a || (a.type !== 'group' && a.type !== 'note')) continue;
    if (![a.x, a.y, a.w, a.h].every(Number.isFinite)) continue;
    const colors = a.type === 'group' ? GROUP_COLORS : NOTE_COLORS;
    const customColor = isHexColor(a.color);
    out.push({
      id: typeof a.id === 'string' ? a.id : newId(),
      type: a.type,
      x: a.x, y: a.y,
      w: Math.max(80, a.w), h: Math.max(50, a.h),
      text: typeof a.text === 'string' ? a.text : '',
      color: colors[a.color] ? a.color
        : customColor ? a.color.toLowerCase()
          : (a.type === 'group' ? 'blue' : 'yellow'),
    });
  }
  return out;
}
