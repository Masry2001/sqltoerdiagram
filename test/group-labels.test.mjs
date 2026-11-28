// Tests for group names: their size as you zoom (never smaller on screen than a
// table's name) and their place on top of sticky notes, on the canvas, in the
// PNG export and in the SVG export. Run: node test/group-labels.test.mjs
let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; } else { fail++; console.error('  ✗ ' + msg); } };

// ---- a pretend browser that records what is drawn ----
const drawn = [];
const ctx = new Proxy({}, {
  get: (t, k) => {
    if (k === 'measureText') return (s) => ({ width: String(s).length * 7 * (parseFloat(/([\d.]+)px/.exec(t.font || '')?.[1]) || 13) / 13 });
    if (k === 'fillText') return (text) => drawn.push({ op: 'text', text: String(text), font: t.font });
    if (k === 'fill') return () => drawn.push({ op: 'fill', style: t.fillStyle });
    return k in t ? t[k] : () => {};
  },
  set: (t, k, v) => { t[k] = v; return true; },
});
const element = () => ({
  style: {}, dataset: {}, value: '', className: '',
  addEventListener() {}, removeEventListener() {}, focus() {}, select() {}, remove() {}, appendChild() {},
  setAttribute() {}, getContext: () => ctx, toDataURL: () => 'data:image/png;base64,',
  getBoundingClientRect: () => ({ left: 0, top: 0, width: 1200, height: 800 }),
});
globalThis.window = { devicePixelRatio: 1, addEventListener() {} };
globalThis.document = { createElement: element, documentElement: { dataset: {} } };
globalThis.requestAnimationFrame = () => 0;
globalThis.cancelAnimationFrame = () => {};

const { groupLabelPx, groupLabelMetrics, groupLabelChip, noteUnder, GROUP_LABEL_PX, TABLE_NAME_FONT } = await import('../src/annotations.js');
const { exportSVG } = await import('../src/svg-export.js');
const { parseSchema } = await import('../src/parse.js');
const { layout } = await import('../src/layout.js');
const { Diagram } = await import('../src/diagram.js');

const SQL = `
CREATE TABLE customers (id INT PRIMARY KEY, name TEXT);
CREATE TABLE orders (id INT PRIMARY KEY, customer_id INT REFERENCES customers(id));`;

function makeDiagram() {
  const canvas = element();
  canvas.parentElement = element();
  const d = new Diagram(canvas);
  d.viewW = 1200; d.viewH = 800;
  const model = parseSchema(SQL);
  layout(model, {});
  d.setModel(model);
  d.cam = { x: 0, y: 0, scale: 1 };
  return d;
}
const near = (a, b) => Math.abs(a - b) < 1e-9;
const fontPx = (font) => parseFloat(/([\d.]+)px/.exec(font)[1]);

// ---- 1. the size of a group's name as you zoom (pure) ----
{
  ok(groupLabelPx(0.08) === GROUP_LABEL_PX && groupLabelPx(0.5) === GROUP_LABEL_PX, 'zoomed out, the name keeps its 13 px on screen');
  ok(near(groupLabelPx(1), TABLE_NAME_FONT * 1.2), 'at 100% the name is 1.2× a table name (16.8 px)');
  ok(near(groupLabelPx(4), TABLE_NAME_FONT * 4 * 1.2), 'zoomed in, the name grows with the tables');
  let grows = true, shrinksInWorld = true, aboveTable = true, notHuge = true;
  let prev = null;
  for (let s = 0.08; s <= 4; s += 0.01) {
    const px = groupLabelPx(s);
    if (px < TABLE_NAME_FONT * s * 1.15) aboveTable = false;
    if (px > Math.max(GROUP_LABEL_PX, TABLE_NAME_FONT * s * 1.25)) notHuge = false;
    if (prev && px < prev.px - 1e-9) grows = false;
    if (prev && px / s > prev.px / prev.s + 1e-9) shrinksInWorld = false;
    prev = { s, px };
  }
  ok(aboveTable, 'at every zoom the name is at least 1.15× a table name on screen');
  ok(notHuge, 'and never more than 1.25× once the tables outgrow 13 px');
  ok(grows, 'zooming in never makes the name smaller on screen');
  ok(shrinksInWorld, 'zooming in never makes the name bigger than before relative to the tables');

  const out = groupLabelMetrics(0.2);
  ok(out.font === 13 && out.pad === 10 && out.mid === 16 && out.height === 32, 'zoomed out, the strip is as before (13 px name, 10 px in, middle 16, strip 32)');
  let fits = true, clearsLayout = true;
  for (let s = 0.08; s <= 4; s += 0.05) {
    const m = groupLabelMetrics(s);
    if (m.mid - m.font * 0.6 < 0 || m.mid + m.font * 0.6 > m.height) fits = false;
    // organize_groups puts notes at least 32 and tables 44 below the box top
    if (s >= 1 && ((m.mid + m.font * 0.6) / s > 32 || m.height / s > 44)) clearsLayout = false;
  }
  ok(fits, 'the name always fits its strip (and hit area)');
  ok(clearsLayout, 'from 100% in, the name stays above where arranged notes (32) and tables (44) start');

  const g = { x: 100, y: 50, w: 400, h: 300 };
  const chip = groupLabelChip(g, 60, 1);
  ok(chip.x > g.x && chip.y > g.y && chip.w > 60 && chip.y + chip.h < g.y + groupLabelMetrics(1).height, 'the chip wraps the name inside its strip');
  ok(noteUnder(chip, [{ type: 'note', x: 110, y: 60, w: 100, h: 80 }]), 'a note over the name is found');
  ok(!noteUnder(chip, [{ type: 'note', x: 110, y: 200, w: 100, h: 80 }, { type: 'group', ...g }]), 'a note elsewhere (or a group) is not');
}

// ---- 2. the canvas draws the name at that size ----
{
  const d = makeDiagram();
  const group = { id: 'g', type: 'group', x: -600, y: -400, w: 500, h: 300, text: 'Shop', color: 'blue' };
  d.setAnnotations([group]);
  const all = { x0: -1e9, y0: -1e9, x1: 1e9, y1: 1e9 };
  for (const s of [0.1, 0.5, 1, 2, 4]) {
    d.cam = { x: 0, y: 0, scale: s };
    drawn.length = 0;
    d._drawGroupLabel(group, all);
    const label = drawn.find((e) => e.op === 'text' && e.text === 'Shop');
    const screen = label && fontPx(label.font) * s;
    ok(label && near(screen, groupLabelPx(s)), `at ${s * 100}% the name is drawn ${groupLabelPx(s).toFixed(1)} px on screen`);
    ok(label && screen > TABLE_NAME_FONT * s, `at ${s * 100}% the name is bigger on screen than a table name`);
  }
}

// ---- 3. draw order: boxes behind, names above the notes ----
{
  const d = makeDiagram();
  const group = { id: 'g', type: 'group', x: 0, y: 0, w: 800, h: 600, text: 'Shop', color: 'amber' };
  const note = { id: 'n', type: 'note', x: 10, y: 4, w: 220, h: 120, text: 'Remember', color: 'yellow' };
  d.setAnnotations([group, note]);
  const order = [];
  for (const k of ['_drawGroup', '_drawNote', '_drawGroupLabel', '_drawEdges']) {
    const orig = d[k].bind(d);
    d[k] = (...args) => { order.push(k); return orig(...args); };
  }
  drawn.length = 0;
  d._render();
  const at = (k) => order.indexOf(k), last = (k) => order.lastIndexOf(k);
  ok(at('_drawGroup') >= 0 && at('_drawGroup') < at('_drawEdges'), 'canvas: the group box is drawn behind the lines');
  ok(at('_drawNote') >= 0 && last('_drawNote') < at('_drawGroupLabel'), 'canvas: the group name is drawn after the notes');
  const noteText = drawn.findIndex((e) => e.op === 'text' && e.text === 'Remember');
  const labelText = drawn.findIndex((e) => e.op === 'text' && e.text === 'Shop');
  const tableText = drawn.findIndex((e) => e.op === 'text' && e.text === 'customers');
  ok(noteText >= 0 && labelText > noteText, 'canvas: the name is painted over the note text');
  ok(tableText >= 0 && labelText > tableText, 'canvas: the name is painted over the tables');
  // over the note, the name sits on a chip of the page colour
  const chipFill = drawn.slice(noteText, labelText).some((e) => e.op === 'fill' && e.style === d.theme.bg);
  ok(chipFill, 'canvas: a name over a note gets a chip behind it');

  note.y = 300;                                   // the note moves away from the name
  drawn.length = 0;
  d._drawGroupLabel(group, { x0: -1e9, y0: -1e9, x1: 1e9, y1: 1e9 });
  ok(!drawn.some((e) => e.op === 'fill'), 'canvas: a name with no note under it has no chip');
  note.y = 4;

  order.length = 0;
  d.exportPNG(1);
  ok(last('_drawNote') >= 0 && last('_drawNote') < at('_drawGroupLabel'), 'PNG export: the group name is drawn after the notes');
  ok(at('_drawGroup') < at('_drawNote'), 'PNG export: the group box is drawn before the notes');
}

// ---- 4. pressing a name over a note moves the group; the rest of the note's header moves the note ----
{
  const d = makeDiagram();
  const group = { id: 'g', type: 'group', x: -2000, y: -2000, w: 800, h: 600, text: 'Shop', color: 'blue' };
  const note = { id: 'n', type: 'note', x: -1984, y: -1970, w: 240, h: 120, text: 'Remember', color: 'yellow' };
  d.setAnnotations([group, note]);
  d.cam = { x: 2000, y: 2000, scale: 1 };        // world (-2000, -2000) at the screen's top-left
  const m = groupLabelMetrics(1);

  d._pointerDown(30, 34);                         // on the name, which lies over the note's header
  ok(d.annoDrag?.a === group, 'a press on the name over a note grabs the group');
  d._pointerUp();
  d._pointerDown(200, 40);                        // the note's header, right of the name
  ok(d.annoDrag?.a === note, 'the note header beside the name still moves the note');
  d._pointerUp();
  d._pointerDown(30, m.height + 4);               // the note's header just under the name's strip
  ok(d.annoDrag?.a === note, 'the note header under the name still moves the note');
  d._pointerUp();

  d._editAt(30, 34);
  ok(d.editing?.anno === group, 'a double-click on the name over a note edits the name');
  d._cancelEdit();
  d._editAt(200, 100);
  ok(d.editing?.anno === note, 'a double-click on the note body edits the note');
  d._cancelEdit();

  group.text = '';                                // an unnamed group draws no name: the note wins
  d._pointerDown(30, 34);
  ok(d.annoDrag?.a === note, 'over an unnamed group, the note header moves the note');
  d._pointerUp();

  group.text = 'Shop';
  d.cam = { x: 2000 * 3, y: 2000 * 3, scale: 3 }; // zoomed in: the name and its hit area are bigger
  const big = groupLabelMetrics(3);
  ok(big.height > 32 * 3 * 0.8, 'zoomed in, the name strip grows with the name');
  d._pointerDown(60, big.height - 4);
  ok(d.annoDrag?.a === group, 'zoomed in, the whole (bigger) name is grabbable');
  d._pointerUp();
}

// ---- 5. SVG export: names on top, a little bigger than table names ----
{
  const model = parseSchema(SQL);
  layout(model, {});
  const t = model.tables[0];
  const group = { id: 'g', type: 'group', x: t.x - 40, y: t.y - 60, w: t.w + 300, h: t.h + 200, text: 'Shop', color: 'green' };
  const note = { id: 'n', type: 'note', x: t.x - 30, y: t.y - 56, w: 200, h: 50, text: 'Remember', color: 'pink' };
  const svg = exportSVG(model, 'light', [group, note]);
  const box = svg.indexOf(`<rect x="${group.x}" y="${group.y}"`);
  const table = svg.indexOf('>customers<');
  const noteAt = svg.indexOf('class="note-header"');
  const label = svg.indexOf('class="group-label"');
  ok(box >= 0 && box < table && box < noteAt, 'SVG: the group box is behind the tables and notes');
  ok(label > noteAt && label > table, 'SVG: the group name comes after (above) the notes and tables');
  const size = parseFloat(/class="group-label"[^>]*font-size="([\d.]+)"/.exec(svg)?.[1]);
  ok(size >= TABLE_NAME_FONT * 1.15 && size <= TABLE_NAME_FONT * 1.25, `SVG: the name (${size} px) is a little bigger than a table name (14 px)`);
  const chip = svg.indexOf('class="group-label-chip"');
  ok(chip > noteAt && chip < label, 'SVG: a name over a note sits on a chip, above the note');
  ok(svg.split('>Shop<').length === 2, 'SVG: the name is drawn once');

  note.y = group.y + 150;
  const clear = exportSVG(model, 'light', [group, note]);
  ok(!clear.includes('group-label-chip'), 'SVG: no chip when no note is under the name');
}

console.log(`group labels: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
