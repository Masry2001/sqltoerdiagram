// Tests for sticky notes that work like groups: any colour, moved only by the
// header strip, carried along by their group box, and kept inside the box when
// the box is arranged. Run: node test/note-groups.test.mjs
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; } else { fail++; console.error('  ✗ ' + msg); } };

// ---- a pretend browser, enough for the Diagram class and the MCP bridge ----
const ctx = new Proxy({}, {
  get: (t, k) => (k === 'measureText' ? (s) => ({ width: String(s).length * 7 }) : k in t ? t[k] : () => {}),
  set: (t, k, v) => { t[k] = v; return true; },
});
const element = () => ({
  style: {}, dataset: {}, value: '', className: '',
  addEventListener() {}, removeEventListener() {}, focus() {}, select() {}, remove() {}, appendChild() {},
  setAttribute() {}, getContext: () => ctx, getBoundingClientRect: () => ({ left: 0, top: 0, width: 1200, height: 800 }),
});
globalThis.window = { devicePixelRatio: 1, addEventListener() {} };
globalThis.document = { createElement: element, documentElement: { dataset: {} } };
globalThis.location = { search: '?embed' };             // the bridge doesn't try to connect
globalThis.requestAnimationFrame = () => 0;
globalThis.cancelAnimationFrame = () => {};
// the bridge imports the app as "/src/…" (served by Vite); point that at src/
const root = pathToFileURL(process.cwd() + '/').href;
register('data:text/javascript,' + encodeURIComponent(`
  export async function resolve(spec, context, next) {
    if (spec.startsWith('/src/')) return next(${JSON.stringify(root)} + spec.slice(1), context);
    return next(spec, context);
  }`));

const { noteColors, noteColorValue, NOTE_COLORS, NOTE_HEADER, sanitizeAnnotations, onNoteHeader, centreInside, notesInGroup, contrast } = await import('../src/annotations.js');
const { arrangeInGroups, noteOwners, noteRow } = await import('../src/group-layout.js');
const { exportSVG } = await import('../src/svg-export.js');
const { parseSchema } = await import('../src/parse.js');
const { layout } = await import('../src/layout.js');
const { routeStraight, pathUnderTables } = await import('../src/orthogonal-router.js');
const { Diagram } = await import('../src/diagram.js');

const SQL = `
CREATE TABLE customers (id INT PRIMARY KEY, name TEXT);
CREATE TABLE orders (id INT PRIMARY KEY, customer_id INT REFERENCES customers(id));
CREATE TABLE products (id INT PRIMARY KEY, title TEXT);
CREATE TABLE order_items (id INT PRIMARY KEY, order_id INT REFERENCES orders(id), product_id INT REFERENCES products(id));
CREATE TABLE suppliers (id INT PRIMARY KEY, name TEXT);`;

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
const rectInside = (r, f) => r.x >= f.x && r.y >= f.y && r.x + r.w <= f.x + f.w && r.y + r.h <= f.y + f.h;

// ---- 1. note colours: the palette plus any colour ----
{
  for (const key of Object.keys(NOTE_COLORS)) {
    const c = noteColors(key);
    ok(c.fill === NOTE_COLORS[key].fill && c.text === NOTE_COLORS[key].text, `${key}: old notes keep their colour`);
    ok(/^#[0-9a-f]{6}$/.test(c.header) && c.header !== c.fill, `${key}: has a header shade`);
  }
  ok(noteColors('nonsense').fill === NOTE_COLORS.yellow.fill, 'an unknown colour falls back to yellow');
  const pink = noteColors('#E05A9B');
  ok(pink.fill !== '#e05a9b' && pink.text !== '#e05a9b', 'a hex note colour is tinted, not used as is');
  // readable for any colour, whatever the theme (notes are light on both)
  const samples = ['#000000', '#ffffff', '#808080', '#ff0000', '#00ff00', '#0000ff', '#ffff00', '#00ffff', '#ff00ff', '#e05a9b', '#1a2b3c', '#f5b14a', '#4ec9b0', '#7f00ff'];
  for (let h = 0; h < 360; h += 15) samples.push('#' + [0, 8, 4].map((n) => { const k = (n + h / 30) % 12; return Math.round(255 * (0.5 - 0.5 * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); }).join(''));
  const worst = Math.min(...samples.map((hex) => { const c = noteColors(hex); return contrast(c.fill, c.text); }));
  ok(worst >= 7, `text on every tinted note is readable (worst contrast ${worst.toFixed(1)} ≥ 7)`);
  const grip = Math.min(...samples.map((hex) => { const c = noteColors(hex); return contrast(c.header, c.text); }));
  ok(grip >= 4.5, `the header strip's grip shows on every tint (worst contrast ${grip.toFixed(1)} ≥ 4.5)`);
  ok(noteColorValue('#E05A9B') === '#e05a9b' && noteColorValue('blue') === NOTE_COLORS.blue.fill, 'the picker starts from the hex, or the fill of a named colour');

  const clean = sanitizeAnnotations([
    { type: 'note', x: 0, y: 0, w: 200, h: 100, color: '#E05A9B' },
    { type: 'note', x: 0, y: 0, w: 200, h: 100, color: 'pink' },
    { type: 'note', x: 0, y: 0, w: 200, h: 100, color: 'url(evil)' },
    { type: 'group', x: 0, y: 0, w: 200, h: 100, color: '#12AB34' },
  ]);
  ok(clean[0].color === '#e05a9b', 'loading keeps a hex note colour (lower case)');
  ok(clean[1].color === 'pink', 'loading keeps a named note colour');
  ok(clean[2].color === 'yellow', 'loading drops a colour that is neither');
  ok(clean[3].color === '#12ab34', 'groups keep their hex colours');

  const model = parseSchema('CREATE TABLE customers (id INT PRIMARY KEY);');
  layout(model, {});
  const svg = exportSVG(model, 'dark', [{ id: 'n', type: 'note', x: 400, y: 0, w: 200, h: 100, text: 'Hello', color: '#e05a9b' }]);
  ok(svg.includes(`fill="${pink.fill}"`) && svg.includes(`fill="${pink.text}"`), 'SVG: a hex note is drawn in its tint, with its text colour');
  ok(svg.includes(`class="note-header"`) && svg.includes(`fill="${pink.header}"`), 'SVG: the note has its header strip');

  // the toolbar: four dots and an "any colour" dot that opens the picker
  const d = makeDiagram();
  const note = { id: 'n1', type: 'note', x: 900, y: 100, w: 200, h: 120, text: 'x', color: 'yellow' };
  d.setAnnotations([note]);
  d.selectedAnno = note;
  const rects = d._annoChromeRects(note);
  ok(rects.colors.length === 4 && rects.custom && !rects.custom.active, 'a note has the four colour dots and the "any colour" dot');
  let picked = null;
  d.onPickColor = (a) => { picked = a; };
  d._pointerDown(rects.custom.cx, rects.custom.cy);
  d._pointerUp();
  ok(picked === note, 'the "any colour" dot opens the colour picker for the note');
  note.color = '#e05a9b';
  ok(d._annoChromeRects(note).custom.active, 'a hex colour marks the "any colour" dot as chosen');
  const blue = d._annoChromeRects(note).colors.find((c) => c.key === 'blue');
  d._pointerDown(blue.cx, blue.cy);
  d._pointerUp();
  ok(note.color === 'blue', 'a named colour dot still works');
  // drawing a note and its toolbar works for named and hex colours
  let drew = true;
  try {
    for (const color of ['yellow', '#e05a9b', 'bogus']) {
      note.color = color;
      d._drawNote(note, { x0: -1e9, y0: -1e9, x1: 1e9, y1: 1e9 });
      d._drawAnnoChrome(note);
    }
  } catch (err) { drew = false; console.error(err); }
  ok(drew, 'notes and their toolbar draw with named, hex and unknown colours');
}

// ---- 2. the header strip is the only handle ----
{
  const note = { x: 100, y: 100, w: 200, h: 120 };
  ok(onNoteHeader(note, 150, 100 + NOTE_HEADER - 1, 1), 'a point on the strip is on the header');
  ok(!onNoteHeader(note, 150, 100 + NOTE_HEADER + 5, 1), 'a point in the body is not');
  ok(onNoteHeader(note, 150, 100 + 30, 0.1), 'far out the strip stays at least 8 screen px tall');
  ok(!onNoteHeader({ ...note, h: 50 }, 150, 160, 0.01), 'but never more than the note');

  const d = makeDiagram();
  let saves = 0;
  d.onLayoutChange = () => { saves++; };
  const n = { id: 'n1', type: 'note', x: 900, y: 100, w: 200, h: 120, text: 'hello', color: 'yellow' };
  d.setAnnotations([n]);
  // press in the body and drag: the note stays put (the view pans instead)
  d._pointerDown(1000, 180);
  ok(d.selectedAnno === n, 'a press on the body selects the note');
  d._pointerMove(1100, 260);
  d._pointerUp();
  ok(n.x === 900 && n.y === 100, 'dragging the body does not move the note');
  ok(d.selectedAnno === n, 'the note stays selected (colour dots, resize handle)');
  d.cam = { x: 0, y: 0, scale: 1 };
  // press on the header and drag: the note moves
  saves = 0;
  d._pointerDown(1000, 110);
  d._pointerMove(1050, 160);
  d._pointerUp();
  ok(n.x === 950 && n.y === 150, 'dragging the header moves the note');
  ok(saves === 1, 'moving a note is one undo step');
  // resizing still works from the bottom-right handle
  const rz = d._annoChromeRects(n).resize;
  d._pointerDown(rz.x + 2, rz.y + 2);
  d._pointerMove(rz.x + 52, rz.y + 32);
  d._pointerUp();
  ok(n.w === 250 && n.h === 150 && n.x === 950, 'the resize handle resizes the note without moving it');
  // double-click on the body edits the text, under the header strip
  let created = null;
  globalThis.document.createElement = (tag) => { created = { tag, ...element() }; return created; };
  d._editAt(1000, 230);
  globalThis.document.createElement = element;
  ok(d.editing?.anno === n && created?.tag === 'textarea', 'double-click on the body edits the note');
  ok(created && parseFloat(created.style.top) === n.y + NOTE_HEADER, 'the text box starts under the header strip');
  d._cancelEdit?.();
  // a note over a table: the press and the double-click go to the note
  const suppliers = d.model.tables.find((t) => t.key === 'suppliers');
  const over = { id: 'n2', type: 'note', x: suppliers.x - 10, y: suppliers.y - 10, w: 200, h: 160, text: 'over a table', color: 'blue' };
  d.setAnnotations([n, over]);
  d.cam = { x: 0, y: 0, scale: 1 };
  const at = [suppliers.x + 30, suppliers.y + 50];        // the note's body, over the table
  const tableAt = [suppliers.x, suppliers.y];
  d._pointerDown(...at);
  d._pointerMove(at[0] + 80, at[1] + 40);
  d._pointerUp();
  ok(over.x === suppliers.x - 10 && suppliers.x === tableAt[0] && suppliers.y === tableAt[1], 'dragging a note\'s body over a table moves neither');
  d.cam = { x: 0, y: 0, scale: 1 };
  d._editAt(...at);
  ok(d.editing?.anno === over, 'double-clicking a note over a table edits the note');
  d._cancelEdit?.();
}

// ---- 3. a group carries the notes inside it ----
{
  const d = makeDiagram();
  let saves = 0;
  d.onLayoutChange = () => { saves++; };
  const tables = d.model.tables;
  const minX = Math.min(...tables.map((t) => t.x)), minY = Math.min(...tables.map((t) => t.y));
  const maxX = Math.max(...tables.map((t) => t.x + t.w)), maxY = Math.max(...tables.map((t) => t.y + t.h));
  const group = { id: 'g', type: 'group', x: minX - 40, y: minY - 200, w: maxX - minX + 80, h: maxY - minY + 260, text: 'Shop', color: 'blue' };
  const inNote = { id: 'n-in', type: 'note', x: minX, y: minY - 160, w: 200, h: 120, text: 'inside', color: 'green' };
  const edgeNote = { id: 'n-edge', type: 'note', x: group.x + group.w - 120, y: minY, w: 200, h: 100, text: 'centre inside', color: '#e05a9b' };
  const outNote = { id: 'n-out', type: 'note', x: group.x + group.w + 300, y: minY, w: 200, h: 100, text: 'outside', color: 'pink' };
  d.setAnnotations([group, inNote, edgeNote, outNote]);
  ok(centreInside(edgeNote, group) && !rectInside(edgeNote, group), 'a note half out of the box but with its centre in it belongs to the group');
  ok(notesInGroup(group, d.annotations).length === 2, 'the group holds the two notes whose centre is inside');
  const before = { in: [inNote.x, inNote.y], edge: [edgeNote.x, edgeNote.y], out: [outNote.x, outNote.y], t: tables.map((t) => [t.x, t.y]) };
  d._pointerDown(group.x + 20, group.y + 10);            // the group's name
  ok(d.annoDrag?.a === group, 'the group is grabbed by its name');
  d._pointerMove(group.x + 20 + 300, group.y + 10 + 150);
  d._pointerUp();
  ok(group.x === minX - 40 + 300, 'the group moved');
  ok(inNote.x === before.in[0] + 300 && inNote.y === before.in[1] + 150, 'a note inside moves with its group');
  ok(edgeNote.x === before.edge[0] + 300 && edgeNote.y === before.edge[1] + 150, 'a note with its centre inside moves too');
  ok(outNote.x === before.out[0] && outNote.y === before.out[1], 'a note outside the group stays');
  ok(tables.every((t, i) => t.x === before.t[i][0] + 300 && t.y === before.t[i][1] + 150), 'the tables move with the group, as before');
  ok(saves === 1, 'the whole move (group, tables, notes) is one undo step');
  // lines go around notes inside groups
  const obstacles = d._straightInput().obstacles;
  ok(obstacles.length === 3 && obstacles.some((o) => o.x === inNote.x && o.y === inNote.y), 'notes inside groups are obstacles for straight lines');
}

// ---- 4. arranging a group keeps its notes inside, at the top ----
{
  const t = (key, x, y, w = 200, h = 140) => ({ key, x, y, w, h });
  const tables = [t('customers', 40, 260), t('orders', 300, 260), t('order_items', 40, 460), t('products', 300, 460), t('suppliers', 1200, 100)];
  const frames = [
    { x: 0, y: 0, w: 560, h: 700, text: 'Shop' },
    { x: 1160, y: 0, w: 300, h: 300, text: 'Supply' },
    { x: 0, y: 900, w: 300, h: 200, text: 'Empty' },        // a box without tables, below Shop
  ];
  const notes = [
    { x: 300, y: 60, w: 220, h: 120 },                       // Shop, right
    { x: 40, y: 80, w: 180, h: 100 },                        // Shop, left
    { x: 1700, y: 0, w: 200, h: 100 },                       // outside every box
    { x: 20, y: 940, w: 160, h: 80 },                        // in the empty box
  ];
  const lines = [['orders', 'customers'], ['order_items', 'orders'], ['order_items', 'products']];
  ok(JSON.stringify(noteOwners(frames, notes)) === '[0,0,-1,2]', 'each note belongs to the box holding its centre');
  const row = noteRow(notes.slice(0, 2), 36);
  ok(row.notes[0].note === notes[1] && row.notes[1].dx === 180 + 36 && row.w === 180 + 36 + 220 && row.h === 120, 'a box\'s notes go in one row, left to right');

  const r = arrangeInGroups(frames, tables, lines, { notes, timeLimit: 300 });
  const shop = r.frames[0];
  const placedTables = tables.slice(0, 4).map((x) => ({ ...x, ...r.positions[x.key] }));
  const [n0, n1] = [{ ...notes[0], ...r.notes[0] }, { ...notes[1], ...r.notes[1] }];
  ok(r.notesKept === 2, 'arrange reports the notes kept inside groups');
  ok(rectInside(n0, shop) && rectInside(n1, shop), 'the notes stay inside their box');
  ok(n1.x < n0.x && n1.y === n0.y && n1.x - shop.x <= 40 && n1.y - shop.y >= 32 && n1.y - shop.y <= 100, 'they sit at the top-left, under the name');
  ok(n0.w === 220 && n1.w === 180 && n0.h === 120, 'they keep their size');
  const notesBottom = Math.max(n0.y + n0.h, n1.y + n1.h);
  ok(placedTables.every((x) => x.y >= notesBottom + 16), 'the tables are packed below the notes');
  ok(placedTables.every((x) => rectInside(x, shop)), 'and the box grows to hold them');
  ok(r.notes[2] === null, 'a note outside every box stays where it is');
  const empty = r.frames[2];
  ok(r.notes[3] && r.notes[3].x - notes[3].x === empty.x - frames[2].x && r.notes[3].y - notes[3].y === empty.y - frames[2].y,
    'a note in a box without tables moves as far as its box');
  ok(empty.y !== frames[2].y, '(that box was pushed by the box above it)');

  // arranging again changes nothing
  const tables2 = tables.map((x) => ({ ...x, ...(r.positions[x.key] || {}) }));
  const notes2 = notes.map((n, i) => ({ ...n, ...(r.notes[i] || {}) }));
  const r2 = arrangeInGroups(r.frames, tables2, lines, { notes: notes2, timeLimit: 300 });
  ok(r2.notes.slice(0, 2).every((p, i) => p.x === notes2[i].x && p.y === notes2[i].y), 'arranging twice leaves the notes where they are');
  ok(tables2.slice(0, 4).every((x) => r2.positions[x.key].y >= notesBottom + 16), 'and the tables below them');

  // a note wider than the box: the box grows wide enough for it
  const wide = arrangeInGroups([{ x: 0, y: 0, w: 300, h: 400 }], [t('a', 40, 200)], [], { notes: [{ x: -100, y: 60, w: 600, h: 80 }], timeLimit: 100 });
  ok(wide.frames[0].w >= 600 + 32 && rectInside({ ...wide.notes[0], w: 600, h: 80 }, wide.frames[0]), 'a wide note keeps its width and the box widens to hold it');
  // no notes: same result as before
  const plain = arrangeInGroups(frames, tables, lines, { timeLimit: 300 });
  ok(plain.notesKept === 0 && plain.notes.length === 0, 'without notes nothing changes');
}

// ---- 4b. the MCP: organize_groups keeps a group's notes inside its new box ----
{
  const d = makeDiagram();
  globalThis.window.__dbdiga = d;
  globalThis.window.__dbdigaDocs = { current: () => ({ name: 'Test diagram' }) };
  const { OPS } = await import('../mcp/bridge.js');
  const tables = d.model.tables;
  const minX = Math.min(...tables.map((t) => t.x)), minY = Math.min(...tables.map((t) => t.y));
  const maxX = Math.max(...tables.map((t) => t.x + t.w)), maxY = Math.max(...tables.map((t) => t.y + t.h));
  const sales = { id: 'g1', type: 'group', x: minX - 40, y: minY - 200, w: maxX - minX + 80, h: maxY - minY + 260, text: 'Sales', color: 'blue' };
  const note = { id: 'n1', type: 'note', x: minX, y: minY - 160, w: 240, h: 110, text: 'About sales', color: '#e05a9b' };
  const loose = { id: 'n2', type: 'note', x: maxX + 900, y: minY, w: 200, h: 100, text: 'Loose', color: 'yellow' };
  d.setAnnotations([sales, note, loose]);
  const looseAt = [loose.x, loose.y];
  const groups = [
    { name: 'Sales', tables: ['customers', 'orders', 'order_items', 'products'] },
    { name: 'Supply', tables: ['suppliers'] },
  ];
  for (const options of [{}, { optimize_lines: true }, { keep_arrangement: true }]) {
    const label = JSON.stringify(options);
    const result = OPS.organize({ groups, ...options });
    const box = d.annotations.find((a) => a.type === 'group' && a.text === 'Sales');
    const inBox = tables.filter((t) => groups[0].tables.includes(t.key));
    ok(result.notes_kept_in_groups === 1, `${label}: organize_groups reports 1 note kept in a group`);
    ok(d.annotations.includes(note) && note.color === '#e05a9b', `${label}: the note is kept, with its colour`);
    ok(rectInside(note, box), `${label}: the note is inside its new box`);
    ok(note.x - box.x <= 40 && note.y - box.y >= 40 && note.y - box.y <= 50, `${label}: at the top-left, under the name`);
    ok(note.w === 240 && note.h === 110, `${label}: with its size kept`);
    ok(inBox.every((t) => t.y >= note.y + note.h + 16 && rectInside(t, box)), `${label}: the tables are packed below it, inside the box`);
    ok(loose.x === looseAt[0] && loose.y === looseAt[1], `${label}: a note outside every group stays where it is`);
  }
  // hex note colours through the MCP
  OPS.annotations({ annotations: [{ type: 'note', x: 0, y: 0, w: 200, h: 100, color: '#AA3366' }, { type: 'note', x: 0, y: 0, w: 200, h: 100, color: 'red' }] });
  ok(d.annotations[0].color === '#aa3366', 'diagram_set_annotations accepts a hex note colour');
  ok(d.annotations[1].color === 'yellow', 'and turns an unknown one into yellow');
}

// ---- 5. straight lines go around a note inside a group ----
{
  const t = (key, x, y) => ({ key, x, y, w: 200, h: 120 });
  const map = new Map([t('orders', 0, 200), t('customers', 700, 200)].map((x) => [x.key, x]));
  const edges = [{ id: 'orders.customer_id>customers.id', fromKey: 'orders', toKey: 'customers' }];
  const group = { x: -40, y: 0, w: 980, h: 400 };
  const note = { x: 300, y: 140, w: 240, h: 240 };
  const { paths, failed } = routeStraight(edges, map, { groups: [group], obstacles: [note] });
  const p = Object.values(paths)[0];
  ok(!failed.length && p && !pathUnderTables(p.points, [note]), 'a line inside a group goes around the group\'s note');
}

console.log(`note groups: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
