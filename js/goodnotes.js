/**
 * Baut eine .goodnotes-Datei aus Bildern.
 *
 * Das Format ist nicht offiziell dokumentiert. Der Aufbau hier folgt dem, was aus echten
 * Goodnotes-Exporten (Schema-Version 24) bekannt ist:
 *
 *   ZIP
 *   ├─ schema.pb               Feld 1 = 24
 *   ├─ document.info.pb        leer
 *   ├─ index.events.pb         Operations-Log: Dokument, Anhänge, Papiere, Seiten
 *   ├─ index.notes.pb          Notiz-ID → notes/<id>
 *   ├─ index.attachments.pb    Anhang-ID → attachments/<id>
 *   ├─ index.search.pb         Anhang-ID → search/<id>
 *   ├─ notes/<id>              Seiteninhalt (hier leer – das Bild ist das Papier)
 *   ├─ attachments/<id>        einseitiges PDF = Seitenhintergrund
 *   ├─ search/<id>             leerer Suchindex des PDFs
 *   └─ thumbnail.jpg           Vorschaubild
 *
 * Jedes Bild wird genau einmal als PDF abgelegt („Papier“). Seiten verweisen nur darauf,
 * deshalb bleibt die Datei auch bei sehr vielen Seiten mit demselben Bild klein.
 */
import { deflateSync } from './vendor/fflate.js';

export const MAX_PAGES = 10000;

const SCHEMA = 24;
/** Seiteneinheiten pro PDF-Punkt (A4 = 595,28 pt = 1091,35 Einheiten). */
const UNIT = 11 / 6;
const A4 = [595.28, 841.89];
/** Größte Seitenkante in pt, damit extreme Panoramen keine Riesenseiten erzeugen. */
const MAX_SIDE = 5000;
/** In allen untersuchten Exporten identisch (Dokument-Felder 3 und 7). */
const SHARED_ID = '5A53E89E-F4C2-4548-8DD3-E9DF9FB4592E';
const LINE_SPACING = 29.33333396911621;

// ───────────────────────── Bytes ─────────────────────────

const encoder = new TextEncoder();
const utf8 = (s) => encoder.encode(s);
const ascii = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);

function concat(parts) {
  let len = 0;
  for (const p of parts) len += p.length;
  const out = new Uint8Array(len);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

function rand32() {
  return crypto.getRandomValues(new Uint32Array(1))[0];
}

function uuid() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID().toUpperCase();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('').toUpperCase();
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Seiten-ID und zugehörige Notiz-ID (= Seiten-ID + 1). */
function pageIds() {
  const u = uuid();
  const even = parseInt(u[35], 16) & 0xe;
  const head = u.slice(0, 35);
  return [head + even.toString(16).toUpperCase(), head + (even + 1).toString(16).toUpperCase()];
}

// ───────────────────────── Protobuf ─────────────────────────

function varint(n) {
  let v = BigInt(n);
  const out = [];
  do {
    let b = Number(v & 0x7fn);
    v >>= 7n;
    if (v) b |= 0x80;
    out.push(b);
  } while (v);
  return Uint8Array.from(out);
}

const key = (field, wire) => varint((field << 3) | wire);
const V = (f, n) => concat([key(f, 0), varint(n)]);
const B = (f, bytes) => concat([key(f, 2), varint(bytes.length), bytes]);
const S = (f, str) => B(f, utf8(str));
const M = (f, ...fields) => B(f, concat(fields));
const F32 = (f, x) => {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setFloat32(0, x, true);
  return concat([key(f, 5), b]);
};
const F64 = (f, x) => {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setFloat64(0, x, true);
  return concat([key(f, 1), b]);
};
/** Ein Eintrag eines längen-präfixierten Protobuf-Stroms. */
const record = (...fields) => {
  const m = concat(fields);
  return concat([varint(m.length), m]);
};
/** Versionsstempel {Zähler, Zufall}, steht in Unterfeld 2 der veränderbaren Werte. */
const stamp = () => M(2, V(1, 1), V(2, rand32()));
const rgba = (f, r, g, b, a) => M(f, F32(1, r), F32(2, g), F32(3, b), F32(4, a));

// ───────────────────────── Seitenlayout ─────────────────────────

/**
 * Seitengröße und Bildposition in PDF-Punkten.
 * mode "original": Seite hat das Seitenverhältnis des Bildes (kurze Kante = A4-Breite).
 * mode "a4": Bild wird vollständig auf eine A4-Seite eingepasst (hoch oder quer).
 */
export function pageLayout(width, height, mode = 'original') {
  const ratio = width / height;
  const landscape = ratio > 1;
  if (mode === 'a4') {
    const [pw, ph] = landscape ? [A4[1], A4[0]] : A4;
    const s = Math.min(pw / width, ph / height);
    const w = Math.min(pw, width * s);
    const h = Math.min(ph, height * s);
    return { pw, ph, x: (pw - w) / 2, y: (ph - h) / 2, w, h, landscape };
  }
  let pw = landscape ? A4[0] * ratio : A4[0];
  let ph = landscape ? A4[0] : A4[0] / ratio;
  const over = Math.max(pw, ph) / MAX_SIDE;
  if (over > 1) {
    pw /= over;
    ph /= over;
  }
  return { pw, ph, x: 0, y: 0, w: pw, h: ph, landscape };
}

// ───────────────────────── PDF ─────────────────────────

const num = (x) => {
  const s = x.toFixed(3).replace(/\.?0+$/, '');
  return s === '-0' ? '0' : s;
};

/** Einseitiges PDF, das ein JPEG auf weißem Grund zeigt. */
export function imagePdf(jpeg, width, height, lay) {
  const content = ascii(
    `q\n1 1 1 rg\n0 0 ${num(lay.pw)} ${num(lay.ph)} re\nf\n` +
      `${num(lay.w)} 0 0 ${num(lay.h)} ${num(lay.x)} ${num(lay.y)} cm\n/Im0 Do\nQ\n`,
  );
  const objects = [
    [ascii('<< /Type /Catalog /Pages 2 0 R >>')],
    [ascii('<< /Type /Pages /Kids [3 0 R] /Count 1 >>')],
    [
      ascii(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(lay.pw)} ${num(lay.ph)}] ` +
          '/Resources << /ProcSet [/PDF /ImageC] /XObject << /Im0 5 0 R >> >> /Contents 4 0 R >>',
      ),
    ],
    [ascii(`<< /Length ${content.length} >>\nstream\n`), content, ascii('endstream')],
    [
      ascii(
        `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB ` +
          `/BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`,
      ),
      jpeg,
      ascii('\nendstream'),
    ],
  ];
  const parts = [ascii('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n')];
  let offset = parts[0].length;
  const offsets = [];
  objects.forEach((body, i) => {
    offsets.push(offset);
    const chunk = concat([ascii(`${i + 1} 0 obj\n`), ...body, ascii('\nendobj\n')]);
    parts.push(chunk);
    offset += chunk.length;
  });
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) xref += `${String(o).padStart(10, '0')} 00000 n \n`;
  xref += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${offset}\n%%EOF\n`;
  parts.push(ascii(xref));
  return concat(parts);
}

// ───────────────────────── ZIP ─────────────────────────

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * ZIP mit denselben Einstellungen wie der Goodnotes-Export: Deflate, UTF-8-Namensflag,
 * keine Extra-Felder, Unix-Herkunft, Modus 100644.
 */
const EMPTY_DEFLATED = deflateSync(new Uint8Array(0));

function zip(files, date = new Date()) {
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  const day = (Math.max(0, date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  const local = [];
  const central = [];
  let offset = 0;
  for (const { name, data, level = 6 } of files) {
    const nm = utf8(name);
    // Tausende leere Notizdateien: nicht jedes Mal neu packen
    const raw = data.length ? deflateSync(data, { level }) : EMPTY_DEFLATED;
    const crc = data.length ? crc32(data) : 0;
    const lh = new Uint8Array(30 + nm.length);
    const lv = new DataView(lh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 8, true);
    lv.setUint16(10, time, true);
    lv.setUint16(12, day, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, raw.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nm.length, true);
    lh.set(nm, 30);
    const cd = new Uint8Array(46 + nm.length);
    const cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 0x0315, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 8, true);
    cv.setUint16(12, time, true);
    cv.setUint16(14, day, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, raw.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nm.length, true);
    cv.setUint32(38, (0o100644 << 16) >>> 0, true);
    cv.setUint32(42, offset, true);
    cd.set(nm, 46);
    local.push(lh, raw);
    central.push(cd);
    offset += lh.length + raw.length;
  }
  const cdBytes = concat(central);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, cdBytes.length, true);
  ev.setUint32(16, offset, true);
  return concat([...local, cdBytes, end]);
}

// ───────────────────────── Dokument ─────────────────────────

const KEY_DIGITS = '123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/**
 * Sortierschlüssel der Seite: Goodnotes ordnet Seiten nach diesem String. Feste Breite und nur
 * Ziffern/Großbuchstaben, damit die Reihenfolge bei jedem Stringvergleich dieselbe ist.
 * Start bei „B…“ und Endung „V“ lassen Platz, um später Seiten davor und dazwischen einzufügen.
 */
export function orderKey(index) {
  const n = KEY_DIGITS.length;
  let v = index + 10 * n ** 3;
  let s = '';
  for (let i = 0; i < 4; i++) {
    s = KEY_DIGITS[v % n] + s;
    v = Math.floor(v / n);
  }
  return s + 'V';
}

/** Entfernt Zeichen, die in Dateinamen Ärger machen. */
export function cleanName(name, fallback = 'Goodnotes Bomb') {
  const s = String(name ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f/\\:*?"<>|]/g, ' ')
    .replace(/\.goodnotes$/i, '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.]+|[\s.]+$/g, '')
    .slice(0, 80)
    .trim();
  return s || fallback;
}

/**
 * @param {object}   opts
 * @param {string}   opts.title      Dokumenttitel
 * @param {{jpeg: Uint8Array, width: number, height: number}[]} opts.images  Bilder in Reihenfolge
 * @param {number}   opts.pageCount  Seitenzahl; die Bilder wiederholen sich der Reihe nach
 * @param {'original'|'a4'} [opts.pageMode]
 * @param {Uint8Array} opts.thumbnail  JPEG-Vorschau der ersten Seite
 * @returns {Uint8Array} Inhalt der .goodnotes-Datei
 */
export function buildGoodnotes({ title, images, pageCount, pageMode = 'original', thumbnail }) {
  if (!images?.length) throw new Error('Kein Bild vorhanden.');
  const total = Math.floor(Number(pageCount));
  if (!(total >= 1 && total <= MAX_PAGES)) throw new Error(`Seitenzahl muss zwischen 1 und ${MAX_PAGES} liegen.`);

  const docId = uuid();
  const device = (BigInt(rand32() & 0x3fffffff) << 32n) | BigInt(rand32());
  let clock = Date.now();
  let lamport = BigInt(clock);
  const now = () => (clock += 1 + Math.random());
  const tick = () => ++lamport;

  const events = [];

  // Dokument
  events.push(
    record(
      S(1, docId),
      M(
        30,
        S(1, docId),
        M(2, S(1, title), stamp()),
        M(3, S(1, SHARED_ID), stamp()),
        M(6, S(1, 'P'), stamp()),
        M(7, S(1, SHARED_ID), stamp()),
        S(9, 'auto'),
        F64(10, now()),
        S(11, uuid()),
        V(13, device),
        V(14, tick()),
        B(17, new Uint8Array(0)),
        B(18, new Uint8Array(0)),
        M(19, stamp()),
        V(20, SCHEMA),
      ),
    ),
  );

  // Ein PDF-Anhang und ein Papier je verwendetem Bild
  const used = Math.min(images.length, total);
  const papers = [];
  for (let i = 0; i < used; i++) {
    const img = images[i];
    const lay = pageLayout(img.width, img.height, pageMode);
    const pdf = imagePdf(img.jpeg, img.width, img.height, lay);
    const attId = uuid();
    const paperId = uuid();
    const W = lay.pw * UNIT;
    const H = lay.ph * UNIT;
    papers.push({ attId, paperId, pdf });

    events.push(
      record(
        S(1, attId),
        M(
          6,
          S(1, attId),
          S(2, attId),
          V(5, pdf.length),
          S(6, docId),
          F64(10, now()),
          S(11, uuid()),
          M(12, V(1, 1), V(2, 1)),
          V(14, device),
          V(15, tick()),
          V(16, SCHEMA),
        ),
      ),
      record(
        S(1, paperId),
        M(
          2,
          S(1, docId),
          S(2, paperId),
          S(4, attId),
          V(5, 1),
          V(6, 1),
          F64(7, LINE_SPACING),
          M(8, F32(1, W), F32(2, H)),
          S(9, `${uuid()}_a4_${lay.landscape ? 2 : 1}_2 - White`),
          F64(10, now()),
          S(11, uuid()),
          M(12, F64(1, LINE_SPACING), stamp()),
          M(13, V(1, 1), stamp()),
          V(15, device),
          V(16, tick()),
          M(17, V(1, 1), stamp()),
          M(
            18,
            M(1, M(1, F32(1, 44), F32(2, 58.66666793823242)), M(2, F32(1, W - 88), F32(2, H - 117.33333587646484))),
            F32(2, 28.416667938232422),
            F32(3, 0.9166666865348816),
            V(5, 1),
          ),
          M(19, stamp()),
          V(21, SCHEMA),
        ),
      ),
      record(
        S(1, attId),
        M(105, S(2, docId), S(3, attId), F64(10, now()), S(11, uuid()), V(13, device), V(14, tick()), V(15, SCHEMA)),
      ),
    );
  }

  // Seiten
  const noteIds = [];
  for (let p = 0; p < total; p++) {
    const [pageId, noteId] = pageIds();
    noteIds.push(noteId);
    events.push(
      record(
        S(1, pageId),
        M(
          54,
          S(1, docId),
          S(2, pageId),
          M(3, S(1, papers[p % used].paperId), stamp()),
          M(4, S(1, orderKey(p)), stamp()),
          F64(10, now()),
          S(11, uuid()),
          V(13, device),
          V(14, tick()),
          V(15, SCHEMA),
          M(17, M(1, M(2, rgba(1, 0.8666666746139526, 0.8666666746139526, 0.8666666746139526, 1), rgba(2, 1, 1, 1, 1))), stamp()),
        ),
      ),
    );
    if (p === 0) {
      // Ansicht startet auf Seite 1
      events.push(
        record(
          S(1, docId),
          M(
            10,
            S(1, docId),
            S(2, pageId),
            S(3, `PagingViewServiceUpdater:${uuid()}`),
            F64(10, now()),
            S(11, uuid()),
            V(13, device),
            V(14, tick()),
            V(15, SCHEMA),
          ),
        ),
      );
    } else {
      events.push(
        record(
          S(1, noteId),
          M(102, S(1, noteId), F64(10, now()), S(11, uuid()), V(13, device), V(14, tick()), V(15, SCHEMA), S(16, docId)),
        ),
      );
    }
  }

  const empty = new Uint8Array(0);
  const searchStub = Uint8Array.from([0x04, 0x10, 0x01, 0x1a, 0x00]);
  const files = [
    { name: 'document.info.pb', data: empty },
    { name: 'index.search.pb', data: concat(papers.map((a) => record(S(1, a.attId), S(2, `search/${a.attId}`), V(3, 1)))) },
    { name: 'index.notes.pb', data: concat(noteIds.map((n) => record(S(1, n), S(2, `notes/${n}`)))) },
    ...papers.map((a) => ({ name: `search/${a.attId}`, data: searchStub })),
    ...noteIds.map((n) => ({ name: `notes/${n}`, data: empty })),
    { name: 'index.events.pb', data: concat(events) },
    { name: 'thumbnail.jpg', data: thumbnail, level: 1 },
    { name: 'index.attachments.pb', data: concat(papers.map((a) => record(S(1, a.attId), S(2, `attachments/${a.attId}`)))) },
    ...papers.map((a) => ({ name: `attachments/${a.attId}`, data: a.pdf, level: 1 })),
    { name: 'schema.pb', data: Uint8Array.from([0x08, SCHEMA]) },
  ];
  return zip(files);
}
