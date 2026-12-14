import { buildGoodnotes, cleanName, pageLayout, MAX_PAGES } from './goodnotes.js';
import { startNetwork } from './network.js';

const MAX_IMAGES = 50;
/** Längste Bildkante in Pixeln und JPEG-Qualität der Seiten. */
const PAGE_SIDE = 2400;
const PAGE_QUALITY = 0.92;
const SEQ_PREVIEW = 10;

const $ = (id) => document.getElementById(id);
const el = {
  deck: $('deck'),
  files: $('files'),
  drop: $('drop'),
  shots: $('shots'),
  shotsHint: $('shots-hint'),
  tools: $('tools'),
  moveBack: $('move-back'),
  moveForth: $('move-forth'),
  remove: $('remove'),
  clear: $('clear'),
  pages: $('pages'),
  minus: $('minus'),
  plus: $('plus'),
  pagesHint: $('pages-hint'),
  seq: $('seq'),
  name: $('name'),
  modeHint: $('mode-hint'),
  notice: $('notice'),
  go: $('go'),
  goLabel: $('go-label'),
  goHint: $('go-hint'),
  result: $('result'),
  resultName: $('result-name'),
  resultMeta: $('result-meta'),
  resultHint: $('result-hint'),
  share: $('share'),
  download: $('download'),
  blast: $('blast'),
  sign: document.querySelector('.sign'),
};

const state = {
  /** @type {{id: number, file: File, thumb: string}[]} */
  images: [],
  selected: null,
  pages: 1,
  pagesTouched: false,
  busy: false,
  /** @type {{file: File, url: string} | null} */
  result: null,
};

let nextId = 1;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const number = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 });
const int = new Intl.NumberFormat('de-DE');

// ───────────────────────── Bilder lesen ─────────────────────────

async function decode(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    if (!img.naturalWidth || !img.naturalHeight) throw new Error('empty image');
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function toBlob(canvas, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/jpeg', quality);
  });
}

/** Zeichnet das Bild auf Weiß (für transparente PNGs) und gibt ein JPEG zurück. */
async function toJpeg(img, maxSide, quality) {
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const width = Math.max(1, Math.round(img.naturalWidth * scale));
  const height = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, width, height);
  const blob = await toBlob(canvas, quality);
  canvas.width = canvas.height = 0;
  return { blob, width, height };
}

/** Vorschaubild des Dokuments: erste Seite so, wie Goodnotes sie zeigen wird. */
async function documentThumbnail(img, mode) {
  const lay = pageLayout(img.naturalWidth, img.naturalHeight, mode);
  const width = 353;
  const height = Math.max(60, Math.min(1200, Math.round((width * lay.ph) / lay.pw)));
  const k = width / lay.pw;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingQuality = 'high';
  // PDF misst von unten, die Zeichenfläche von oben
  ctx.drawImage(img, lay.x * k, (lay.ph - lay.y - lay.h) * k, lay.w * k, lay.h * k);
  const blob = await toBlob(canvas, 0.85);
  canvas.width = canvas.height = 0;
  return new Uint8Array(await blob.arrayBuffer());
}

async function addFiles(fileList) {
  const files = Array.from(fileList || []).filter((f) => f.type.startsWith('image/') || /\.(heic|heif)$/i.test(f.name));
  if (!files.length) return;
  hideNotice();
  const failed = [];
  let skipped = 0;
  for (const file of files) {
    if (state.images.length >= MAX_IMAGES) {
      skipped++;
      continue;
    }
    try {
      const img = await decode(file);
      const { blob } = await toJpeg(img, 320, 0.8);
      state.images.push({ id: nextId++, file, thumb: URL.createObjectURL(blob) });
      changed();
    } catch {
      failed.push(file.name || 'Bild');
    }
  }
  if (failed.length) {
    notice(
      failed.length === 1
        ? `„${failed[0]}“ konnte nicht gelesen werden. Probier es als JPG oder PNG.`
        : `${failed.length} Bilder konnten nicht gelesen werden. Probier sie als JPG oder PNG.`,
    );
  } else if (skipped) {
    notice(`Höchstens ${MAX_IMAGES} Bilder. ${skipped === 1 ? 'Ein Bild wurde' : `${skipped} Bilder wurden`} nicht hinzugefügt.`);
  }
}

// ───────────────────────── Zustand → Oberfläche ─────────────────────────

function pageCount() {
  return state.pagesTouched ? state.pages : Math.max(1, state.images.length);
}

/** Jede Änderung macht eine fertige Datei ungültig. */
function changed() {
  if (state.result) {
    URL.revokeObjectURL(state.result.url);
    state.result = null;
  }
  el.sign.classList.remove('is-lit');
  render();
}

function render() {
  const n = state.images.length;
  const pages = pageCount();
  const has = n > 0;

  // Bilder
  el.drop.hidden = has;
  el.shots.hidden = !has;
  el.clear.hidden = !has;
  if (state.selected !== null && !state.images.some((i) => i.id === state.selected)) state.selected = null;
  renderShots();
  const index = state.images.findIndex((i) => i.id === state.selected);
  el.tools.hidden = index < 0;
  el.shotsHint.hidden = !has || index >= 0 || n < 2;
  el.moveBack.disabled = index <= 0;
  el.moveForth.disabled = index < 0 || index >= n - 1;

  // Seiten
  if (document.activeElement !== el.pages) el.pages.value = String(pages);
  el.pages.dataset.digits = String(el.pages.value.length);
  el.minus.disabled = pages <= 1;
  el.plus.disabled = pages >= MAX_PAGES;
  for (const chip of document.querySelectorAll('.chip')) {
    chip.setAttribute('aria-pressed', String(Number(chip.dataset.pages) === pages));
  }
  el.pagesHint.textContent = pagesHint(n, pages);
  renderSequence(pages);

  // Erstellen
  const done = Boolean(state.result);
  el.go.hidden = done;
  el.goHint.hidden = done || has;
  el.go.disabled = !has || state.busy;
  el.go.classList.toggle('is-busy', state.busy);
  if (!state.busy) el.goLabel.textContent = 'Datei erstellen';
  el.result.hidden = !done;
}

function pagesHint(n, pages) {
  const count = int.format(pages);
  const p = pages === 1 ? 'einer Seite' : `allen ${count} Seiten`;
  if (n === 0) return `Höchstens ${int.format(MAX_PAGES)} Seiten.`;
  if (n === 1) return pages === 1 ? 'Eine Seite mit deinem Bild.' : `Dasselbe Bild auf ${p}.`;
  if (pages === n) return 'Jedes Bild bekommt eine Seite, in deiner Reihenfolge.';
  if (pages < n) return pages === 1 ? 'Nur das erste Bild wird verwendet.' : `Nur die ersten ${pages} Bilder werden verwendet.`;
  return `Die ${n} Bilder wiederholen sich der Reihe nach, bis ${count} Seiten voll sind.`;
}

function renderShots() {
  const frag = document.createDocumentFragment();
  state.images.forEach((image, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'shot';
    b.dataset.id = String(image.id);
    b.setAttribute('aria-pressed', String(image.id === state.selected));
    b.setAttribute('aria-label', `Bild ${i + 1} von ${state.images.length}`);
    const img = document.createElement('img');
    img.src = image.thumb;
    img.alt = '';
    img.draggable = false;
    const badge = document.createElement('span');
    badge.className = 'shot__n';
    badge.textContent = String(i + 1);
    b.append(img, badge);
    frag.append(b);
  });
  if (state.images.length && state.images.length < MAX_IMAGES) {
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'shot shot--add';
    add.dataset.add = '1';
    add.setAttribute('aria-label', 'Weitere Bilder hinzufügen');
    add.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>';
    frag.append(add);
  }
  el.shots.replaceChildren(frag);
}

function renderSequence(pages) {
  const n = state.images.length;
  el.seq.hidden = n < 2;
  if (n < 2) {
    el.seq.replaceChildren();
    return;
  }
  const frag = document.createDocumentFragment();
  const shown = Math.min(pages, SEQ_PREVIEW);
  for (let p = 0; p < shown; p++) {
    const li = document.createElement('li');
    const img = document.createElement('img');
    img.src = state.images[p % n].thumb;
    img.alt = `Bild ${(p % n) + 1}`;
    const label = document.createElement('span');
    label.textContent = String(p + 1);
    li.append(img, label);
    frag.append(li);
  }
  if (pages > shown) {
    const li = document.createElement('li');
    const more = document.createElement('span');
    more.className = 'seq__more';
    more.textContent = `+${int.format(pages - shown)}`;
    const label = document.createElement('span');
    label.textContent = `bis ${int.format(pages)}`;
    li.append(more, label);
    frag.append(li);
  }
  el.seq.replaceChildren(frag);
}

function notice(text) {
  el.notice.textContent = text;
  el.notice.hidden = false;
}

function hideNotice() {
  el.notice.hidden = true;
}

function setPages(value) {
  const v = Math.max(1, Math.min(MAX_PAGES, Math.floor(Number(value)) || 1));
  state.pages = v;
  state.pagesTouched = true;
  changed();
}

// ───────────────────────── Erstellen ─────────────────────────

const frame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));

function progress(p, label) {
  el.go.style.setProperty('--p', String(Math.max(0, Math.min(1, p))));
  el.goLabel.textContent = label;
}

async function create() {
  if (state.busy || !state.images.length) return;
  const pages = pageCount();
  const mode = new FormData(el.deck).get('mode') === 'a4' ? 'a4' : 'original';
  const title = cleanName(el.name.value);
  const used = state.images.slice(0, Math.min(state.images.length, pages));

  state.busy = true;
  hideNotice();
  render();
  progress(0, 'Bilder werden vorbereitet');
  await frame();

  try {
    const images = [];
    let thumbnail = null;
    for (let i = 0; i < used.length; i++) {
      const img = await decode(used[i].file);
      const { blob, width, height } = await toJpeg(img, PAGE_SIDE, PAGE_QUALITY);
      images.push({ jpeg: new Uint8Array(await blob.arrayBuffer()), width, height });
      if (i === 0) thumbnail = await documentThumbnail(img, mode);
      progress(((i + 1) / (used.length + 1)) * 0.9, used.length > 1 ? `Bild ${i + 1} von ${used.length}` : 'Bild wird vorbereitet');
      await frame();
    }
    progress(0.94, 'Datei wird gebaut');
    el.go.classList.add('is-building');
    await frame();
    const bytes = await build({ title, images, pageCount: pages, pageMode: mode, thumbnail });
    const file = new File([bytes], `${title}.goodnotes`, { type: 'application/octet-stream' });
    progress(1, 'Fertig');
    await frame();

    state.result = { file, url: URL.createObjectURL(file) };
    state.busy = false;
    showResult(pages);
    render();
    detonate();
    el.result.scrollIntoView({ block: 'nearest', behavior: reducedMotion.matches ? 'auto' : 'smooth' });
    // Direkt nach dem Tippen darf das Teilen-Menü oft noch ohne zweiten Tipp aufgehen.
    if (canShare(file)) share({ quiet: true });
  } catch (err) {
    console.error(err);
    state.busy = false;
    render();
    notice('Die Datei konnte nicht erstellt werden. Versuch es mit weniger oder kleineren Bildern.');
  } finally {
    el.go.classList.remove('is-building');
  }
}

/**
 * Baut die Datei in einem Worker, damit die Seite auch bei 10.000 Seiten flüssig bleibt.
 * Startet der Worker nicht (alter Browser), wird direkt hier gebaut.
 */
function build(payload) {
  return new Promise((resolve, reject) => {
    const local = () => {
      try {
        resolve(buildGoodnotes(payload));
      } catch (err) {
        reject(err);
      }
    };
    let worker;
    try {
      worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    } catch {
      local();
      return;
    }
    let ready = false;
    const giveUp = setTimeout(() => {
      if (ready) return;
      worker.terminate();
      local();
    }, 4000);
    worker.onmessage = ({ data }) => {
      if (data.type === 'ready') {
        ready = true;
        clearTimeout(giveUp);
        // Die Bilddaten wandern in den Worker, statt kopiert zu werden.
        worker.postMessage(payload, [...payload.images.map((i) => i.jpeg.buffer), payload.thumbnail.buffer]);
        return;
      }
      worker.terminate();
      if (data.ok) resolve(data.bytes);
      else reject(new Error(data.message));
    };
    worker.onerror = (e) => {
      e.preventDefault?.();
      clearTimeout(giveUp);
      worker.terminate();
      if (ready) reject(new Error(e.message || 'Worker abgebrochen'));
      else local();
    };
  });
}

function showResult(pages) {
  const { file } = state.result;
  const mb = file.size / 1048576;
  const size = mb >= 1 ? `${number.format(mb)} MB` : `${Math.max(1, Math.round(file.size / 1024))} KB`;
  el.resultName.textContent = file.name;
  el.resultMeta.textContent = `${int.format(pages)} ${pages === 1 ? 'Seite' : 'Seiten'}, ${size}`;
  const sharing = canShare(file);
  el.share.hidden = !sharing;
  el.download.classList.toggle('btn--lit', !sharing);
  el.download.classList.toggle('btn--ghost', sharing);
  el.resultHint.textContent = sharing
    ? 'Tippe auf Teilen und wähle Goodnotes.'
    : 'Öffne die Datei nach dem Herunterladen mit Goodnotes.';
}

function canShare(file) {
  try {
    return typeof navigator.share === 'function' && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
}

async function share({ quiet = false } = {}) {
  if (!state.result) return;
  try {
    await navigator.share({ files: [state.result.file] });
  } catch (err) {
    // AbortError: Menü geschlossen. NotAllowedError beim automatischen Versuch: Knopf bleibt da.
    if (quiet || err?.name === 'AbortError') return;
    notice('Teilen hat nicht geklappt. Lade die Datei stattdessen herunter.');
  }
}

function download() {
  if (!state.result) return;
  const a = document.createElement('a');
  a.href = state.result.url;
  a.download = state.result.file.name;
  document.body.append(a);
  a.click();
  a.remove();
}

/** Druckwelle vom Ergebnis aus: das Schild schaltet auf volle Kraft, das Punktnetz fliegt auseinander. */
function detonate() {
  el.sign.classList.add('is-lit');
  if (reducedMotion.matches) return;
  const r = el.result.getBoundingClientRect();
  net.burst(r.left + r.width / 2, r.top + r.height / 2);
  el.blast.style.setProperty('--bx', `${r.left + r.width / 2}px`);
  el.blast.style.setProperty('--by', `${r.top + r.height / 2}px`);
  el.blast.classList.remove('is-on');
  void el.blast.offsetWidth;
  el.blast.classList.add('is-on');
}

// ───────────────────────── Ereignisse ─────────────────────────

el.files.addEventListener('change', async () => {
  const files = Array.from(el.files.files || []);
  el.files.value = '';
  await addFiles(files);
});

el.shots.addEventListener('click', (e) => {
  const b = e.target.closest('.shot');
  if (!b) return;
  if (b.dataset.add) {
    el.files.click();
    return;
  }
  const id = Number(b.dataset.id);
  state.selected = state.selected === id ? null : id;
  render();
  el.shots.querySelector(`[data-id="${id}"]`)?.focus({ preventScroll: true });
});

function move(delta) {
  const i = state.images.findIndex((x) => x.id === state.selected);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= state.images.length) return;
  [state.images[i], state.images[j]] = [state.images[j], state.images[i]];
  changed();
}

el.moveBack.addEventListener('click', () => move(-1));
el.moveForth.addEventListener('click', () => move(1));

el.remove.addEventListener('click', () => {
  const i = state.images.findIndex((x) => x.id === state.selected);
  if (i < 0) return;
  URL.revokeObjectURL(state.images[i].thumb);
  state.images.splice(i, 1);
  state.selected = null;
  changed();
});

el.clear.addEventListener('click', () => {
  for (const image of state.images) URL.revokeObjectURL(image.thumb);
  state.images = [];
  state.selected = null;
  hideNotice();
  changed();
});

// Ziehen und Ablegen, Einfügen aus der Zwischenablage
let dragDepth = 0;
const hasFiles = (e) => Array.from(e.dataTransfer?.types || []).includes('Files');

addEventListener('dragenter', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth++;
  el.drop.classList.add('is-over');
});
addEventListener('dragover', (e) => {
  if (hasFiles(e)) e.preventDefault();
});
addEventListener('dragleave', (e) => {
  if (!hasFiles(e)) return;
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) el.drop.classList.remove('is-over');
});
addEventListener('drop', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth = 0;
  el.drop.classList.remove('is-over');
  addFiles(e.dataTransfer.files);
});
addEventListener('paste', (e) => {
  const files = Array.from(e.clipboardData?.files || []);
  if (files.some((f) => f.type.startsWith('image/'))) {
    e.preventDefault();
    addFiles(files);
  }
});

// Seiten
el.pages.addEventListener('input', () => {
  const digits = el.pages.value.replace(/\D/g, '').slice(0, 5);
  if (digits !== el.pages.value) el.pages.value = digits;
  el.pages.dataset.digits = String(digits.length);
  if (digits) setPages(digits);
});
el.pages.addEventListener('focus', () => el.pages.select());
el.pages.addEventListener('blur', () => {
  if (!el.pages.value) setPages(pageCount());
  else render();
});
el.pages.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    e.preventDefault();
    setPages(pageCount() + (e.key === 'ArrowUp' ? 1 : -1));
    el.pages.value = String(state.pages);
  }
});

/** Gedrückt halten zählt schneller. */
function holdable(button, delta) {
  let timer = null;
  let fired = false;
  const stop = () => {
    clearTimeout(timer);
    timer = null;
  };
  let ticks = 0;
  const step = (delay) => {
    fired = true;
    ticks++;
    // je länger gehalten, desto größere Schritte: 1, 5, 25, 100
    const size = ticks < 8 ? 1 : ticks < 22 ? 5 : ticks < 44 ? 25 : 100;
    setPages(pageCount() + delta * size);
    if (button.disabled) return stop();
    timer = setTimeout(() => step(Math.max(45, delay * 0.82)), delay);
  };
  button.addEventListener('pointerdown', (e) => {
    if (e.button || button.disabled) return;
    stop();
    fired = false;
    ticks = 0;
    timer = setTimeout(() => step(140), 380);
  });
  button.addEventListener('pointerup', stop);
  for (const type of ['pointerleave', 'pointercancel', 'blur']) {
    button.addEventListener(type, () => {
      stop();
      fired = false;
    });
  }
  button.addEventListener('click', () => {
    if (!fired) setPages(pageCount() + delta);
    fired = false;
  });
  button.addEventListener('contextmenu', (e) => e.preventDefault());
}
holdable(el.minus, -1);
holdable(el.plus, 1);

for (const chip of document.querySelectorAll('.chip')) {
  chip.addEventListener('click', () => setPages(chip.dataset.pages));
}

// Name und Format
el.name.addEventListener('input', changed);
el.name.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    el.name.blur();
  }
});
for (const radio of el.deck.querySelectorAll('input[name="mode"]')) {
  radio.addEventListener('change', () => {
    el.modeHint.textContent =
      radio.value === 'a4' ? 'Jedes Bild wird ganz auf eine A4-Seite gesetzt, hoch oder quer.' : 'Jede Seite bekommt das Format ihres Bildes.';
    changed();
  });
}

el.deck.addEventListener('submit', (e) => {
  e.preventDefault();
  create();
});
el.share.addEventListener('click', () => share());
el.download.addEventListener('click', download);

// ───────────────────────── Licht und Schild ─────────────────────────

/** Passt jede Zeile des Schilds exakt auf die verfügbare Breite ein. */
let fittedWidth = 0;
function fitSign(force = false) {
  const width = el.sign.clientWidth;
  if (!width || (width === fittedWidth && force !== true)) return;
  fittedWidth = width;
  for (const line of el.sign.querySelectorAll('.sign__line')) {
    line.style.fontSize = '100px';
    const natural = line.getBoundingClientRect().width;
    if (natural) line.style.fontSize = `${((100 * (width - 6)) / natural).toFixed(2)}px`;
  }
}

const net = startNetwork($('bgnet'));

fitSign();
document.fonts?.ready.then(() => fitSign(true));
// Das Schild selbst beobachten: seine Breite hängt auch an der Fensterhöhe, nicht nur an der Spalte.
new ResizeObserver(() => fitSign()).observe(el.sign);

// Zeigerlicht innerhalb einer Röhre folgt Zeiger oder Finger.
let pending = null;
function onPointer(e) {
  pending = e;
  if (onPointer.raf) return;
  onPointer.raf = requestAnimationFrame(() => {
    onPointer.raf = 0;
    const { clientX, clientY, target } = pending;
    const glow = target instanceof Element ? target.closest('[data-glow]') : null;
    if (glow) {
      const r = glow.getBoundingClientRect();
      glow.style.setProperty('--mx', `${clientX - r.left}px`);
      glow.style.setProperty('--my', `${clientY - r.top}px`);
    }
  });
}
addEventListener('pointermove', onPointer, { passive: true });
addEventListener('pointerdown', onPointer, { passive: true });

render();
