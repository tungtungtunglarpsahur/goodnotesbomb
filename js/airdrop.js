/**
 * AirDrop Bomb: wie viele Kopien eines Bildes rausgehen und wie sie heißen.
 * Nur reine Rechnung, damit es sich ohne Browser prüfen lässt.
 */

/** Höchstens so viele Bilder auf einmal teilen – mehr will niemand per Share-Menü verschicken. */
export const MAX_COPIES = 500;

/**
 * Reihenfolge der Kopien: die Bilder wiederholen sich der Reihe nach,
 * bis `amount` voll ist. Ein Bild → jede Kopie ist dasselbe Bild.
 *
 * @param {number} imageCount wie viele Bilder gewählt sind
 * @param {number} amount wie viele Kopien rausgehen sollen
 * @returns {number[]} Index des Bildes für jede Kopie
 */
export function copyOrder(imageCount, amount) {
  const n = Math.max(0, Math.floor(Number(imageCount) || 0));
  const total = Math.max(0, Math.floor(Number(amount) || 0));
  if (!n || !total) return [];
  return Array.from({ length: total }, (_, i) => i % n);
}

/**
 * Eigener Name pro Kopie, damit der Empfänger50 Einzeldateien bekommt
 * und keine Datei die nächste überschreibt.
 *
 * @param {string} original Dateiname des hochgeladenen Bildes
 * @param {number} index nullbasierte Position der Kopie
 * @param {number} amount Anzahl aller Kopien
 */
export function copyName(original, index, total) {
  const name = original || 'Bild';
  if (total <= 1) return name;
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  return `${base} (${index + 1})${ext}`;
}
