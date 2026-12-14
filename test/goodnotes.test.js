import test from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync } from '../js/vendor/fflate.js';
import { buildGoodnotes, cleanName, orderKey, pageLayout, imagePdf, MAX_PAGES } from '../js/goodnotes.js';

// 24 × 32 px großes Test-JPEG
const JPEG = Uint8Array.from(
  atob(
    '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAoHBwgHBgoICAgLCgoLDhgQDg0NDh0VFhEYIx8lJCIfIiEmKzcvJik0KSEiMEExNDk7Pj4+JS5ESUM8SDc9Pjv/2wBDAQoLCw4NDhwQEBw7KCIoOzs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozv/wAARCAAgABgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDs/iF8Qv8AhA/7P/4lf2/7b5v/AC8eVs2bf9ls53/pXGf8NCf9St/5P/8A2uj9oT/mX/8At5/9pV4zQB9M/D34hf8ACef2h/xK/sH2Lyv+Xjzd+/d/srjGz9aK4z9nv/mYP+3b/wBq0UAH7Qn/ADL/AP28/wDtKvGa+mfiF8Pf+E8/s/8A4mn2D7F5v/Lv5u/ft/2lxjZ+tcZ/wz3/ANTT/wCSH/2ygA/Z7/5mD/t2/wDatFdn8Pfh7/wgf9of8TT7f9t8r/l38rZs3f7TZzv/AEooA//Z',
  ),
  (c) => c.charCodeAt(0),
);
const image = () => ({ jpeg: JPEG, width: 24, height: 32 });
const text = (b) => new TextDecoder().decode(b);

// ── kleiner Protobuf-Leser für die Prüfung ──
function varint(b, i) {
  let r = 0n;
  let s = 0n;
  for (;;) {
    const c = b[i++];
    r |= BigInt(c & 0x7f) << s;
    s += 7n;
    if (!(c & 0x80)) return [r, i];
  }
}
function parse(b) {
  const out = [];
  let i = 0;
  while (i < b.length) {
    let k;
    [k, i] = varint(b, i);
    const field = Number(k >> 3n);
    const wire = Number(k & 7n);
    let value;
    if (wire === 0) [value, i] = varint(b, i);
    else if (wire === 1) (value = b.subarray(i, i + 8)), (i += 8);
    else if (wire === 5) (value = b.subarray(i, i + 4)), (i += 4);
    else if (wire === 2) {
      let len;
      [len, i] = varint(b, i);
      value = b.subarray(i, i + Number(len));
      i += Number(len);
    } else throw new Error(`wire type ${wire}`);
    out.push({ field, wire, value });
  }
  assert.equal(i, b.length);
  return out;
}
function stream(b) {
  const out = [];
  let i = 0;
  while (i < b.length) {
    let len;
    [len, i] = varint(b, i);
    out.push(b.subarray(i, i + Number(len)));
    i += Number(len);
  }
  return out;
}
const get = (msg, field) => msg.find((f) => f.field === field)?.value;

function read(bytes) {
  const files = unzipSync(bytes);
  const events = stream(files['index.events.pb']).map((r) => {
    const m = parse(r);
    assert.equal(m.length, 2);
    return { id: text(m[0].value), type: m[1].field, body: parse(m[1].value) };
  });
  return { files, events, of: (type) => events.filter((e) => e.type === type) };
}

test('ein Bild auf vielen Seiten: ein Anhang, ein Papier, n Seiten', () => {
  const doc = read(buildGoodnotes({ title: 'Mathe', images: [image()], pageCount: 25, thumbnail: JPEG }));
  assert.equal(doc.of(30).length, 1);
  assert.equal(text(get(parse(get(doc.of(30)[0].body, 2)), 1)), 'Mathe');
  assert.equal(doc.of(6).length, 1);
  assert.equal(doc.of(2).length, 1);
  assert.equal(doc.of(54).length, 25);
  const paper = doc.of(2)[0].id;
  for (const page of doc.of(54)) assert.equal(text(get(parse(get(page.body, 3)), 1)), paper);
});

test('mehrere Bilder wiederholen sich der Reihe nach', () => {
  const doc = read(buildGoodnotes({ title: 't', images: [image(), image(), image()], pageCount: 8, thumbnail: JPEG }));
  const papers = doc.of(2).map((p) => p.id);
  assert.equal(papers.length, 3);
  const order = doc.of(54).map((p) => papers.indexOf(text(get(parse(get(p.body, 3)), 1))));
  assert.deepEqual(order, [0, 1, 2, 0, 1, 2, 0, 1]);
});

test('weniger Seiten als Bilder: nur die ersten Bilder landen in der Datei', () => {
  const doc = read(buildGoodnotes({ title: 't', images: [image(), image(), image()], pageCount: 2, thumbnail: JPEG }));
  assert.equal(doc.of(6).length, 2);
  assert.equal(Object.keys(doc.files).filter((n) => n.startsWith('attachments/')).length, 2);
});

test('Seitenschlüssel sind eindeutig und aufsteigend', () => {
  const keys = Array.from({ length: MAX_PAGES }, (_, i) => orderKey(i));
  assert.deepEqual([...keys].sort(), keys);
  assert.equal(new Set(keys).size, keys.length);
  const doc = read(buildGoodnotes({ title: 't', images: [image()], pageCount: 40, thumbnail: JPEG }));
  const used = doc.of(54).map((p) => text(get(parse(get(p.body, 4)), 1)));
  assert.deepEqual(used, keys.slice(0, 40));
});

test('alle Verweise zeigen auf vorhandene Dateien', () => {
  const doc = read(buildGoodnotes({ title: 't', images: [image(), image()], pageCount: 5, thumbnail: JPEG }));
  const { files } = doc;
  for (const name of ['schema.pb', 'document.info.pb', 'index.notes.pb', 'index.attachments.pb', 'index.search.pb', 'index.events.pb', 'thumbnail.jpg']) {
    assert.ok(name in files, name);
  }
  assert.deepEqual([...files['schema.pb']], [0x08, 24]);
  const listed = new Set();
  for (const index of ['index.notes.pb', 'index.attachments.pb', 'index.search.pb']) {
    for (const rec of stream(files[index])) {
      const m = parse(rec);
      const path = text(get(m, 2));
      assert.ok(path in files, `${index} → ${path}`);
      assert.ok(path.endsWith(text(get(m, 1))));
      listed.add(path);
    }
  }
  for (const name of Object.keys(files)) if (name.includes('/')) assert.ok(listed.has(name), `${name} steht in keinem Index`);

  const docId = doc.of(30)[0].id;
  for (const att of doc.of(6)) {
    assert.equal(Number(get(att.body, 5)), files[`attachments/${att.id}`].length);
    assert.equal(text(get(att.body, 6)), docId);
  }
  const attachments = new Set(doc.of(6).map((a) => a.id));
  for (const paper of doc.of(2)) assert.ok(attachments.has(text(get(paper.body, 4))));
  for (const page of doc.of(54)) {
    const last = parseInt(page.id.at(-1), 16);
    const note = page.id.slice(0, -1) + (last + 1).toString(16).toUpperCase();
    assert.ok(`notes/${note}` in files, 'Notizdatei der Seite');
  }
});

test('das Papier-PDF hat stimmige Querverweise', () => {
  const lay = pageLayout(24, 32, 'original');
  const pdf = imagePdf(JPEG, 24, 32, lay);
  const s = Array.from(pdf, (c) => String.fromCharCode(c)).join('');
  assert.ok(s.startsWith('%PDF-1.4'));
  const start = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(s)[1]);
  assert.equal(s.slice(start, start + 4), 'xref');
  const rows = [...s.slice(start).matchAll(/(\d{10}) 00000 n /g)].map((m) => Number(m[1]));
  assert.equal(rows.length, 5);
  rows.forEach((off, i) => assert.ok(s.startsWith(`${i + 1} 0 obj`, off), `Objekt ${i + 1}`));
  assert.ok(s.includes(`/Length ${JPEG.length} >>`));
});

test('Seitenlayout', () => {
  const portrait = pageLayout(1200, 1600, 'original');
  assert.equal(portrait.pw, 595.28);
  assert.ok(Math.abs(portrait.ph - 595.28 / 0.75) < 1e-9);
  const wide = pageLayout(1600, 900, 'original');
  assert.equal(wide.ph, 595.28);
  assert.ok(wide.landscape);
  const a4 = pageLayout(1600, 900, 'a4');
  assert.deepEqual([a4.pw, a4.ph], [841.89, 595.28]);
  assert.ok(a4.x >= 0 && a4.y >= 0 && a4.x + a4.w <= a4.pw + 1e-9 && a4.y + a4.h <= a4.ph + 1e-9);
  const pano = pageLayout(40000, 100, 'original');
  assert.ok(Math.max(pano.pw, pano.ph) <= 5000 + 1e-9);
});

test('Namen werden bereinigt', () => {
  assert.equal(cleanName('  Bio: Zelle / Teil 1?  '), 'Bio Zelle Teil 1');
  assert.equal(cleanName('Heft.goodnotes'), 'Heft');
  assert.equal(cleanName(''), 'Goodnotes Bomb');
  assert.equal(cleanName('...'), 'Goodnotes Bomb');
  assert.equal(cleanName('Schöne Grüße 🎉'), 'Schöne Grüße 🎉');
});

test('ungültige Eingaben werden abgelehnt', () => {
  assert.throws(() => buildGoodnotes({ title: 't', images: [], pageCount: 1, thumbnail: JPEG }));
  assert.throws(() => buildGoodnotes({ title: 't', images: [image()], pageCount: 0, thumbnail: JPEG }));
  assert.throws(() => buildGoodnotes({ title: 't', images: [image()], pageCount: MAX_PAGES + 1, thumbnail: JPEG }));
});
