import test from 'node:test';
import assert from 'node:assert/strict';
import { copyName, copyOrder, MAX_COPIES } from '../js/airdrop.js';

test('eineiiges Bild: jede Kopie zeigt dasselbe Bild', () => {
  const order = copyOrder(1, 50);
  assert.equal(order.length, 50);
  assert.ok(order.every((i) => i === 0));
});

test('mehrere Bilder wiederholen sich der Reihe nach', () => {
  assert.deepEqual(copyOrder(3, 7), [0, 1, 2, 0, 1, 2, 0]);
  assert.deepEqual(copyOrder(2, 4), [0, 1, 0, 1]);
});

test('ohne Bilder oder ohne Anzahl kommt nichts heraus', () => {
  assert.deepEqual(copyOrder(0, 50), []);
  assert.deepEqual(copyOrder(3, 0), []);
  assert.deepEqual(copyOrder(NaN, 50), []);
});

test('eine Kopie behält den Ursprungsnamen', () => {
  assert.equal(copyName('foto.jpg', 0, 1), 'foto.jpg');
});

test('jede Kopie bekommt einen eigenen Namen', () => {
  assert.equal(copyName('foto.jpg', 0, 50), 'foto (1).jpg');
  assert.equal(copyName('foto.jpg', 49, 50), 'foto (50).jpg');
  assert.equal(copyName('foto', 1, 3), 'foto (2)');
  assert.equal(copyName('a.tar.gz', 1, 3), 'a.tar (2).gz');
  assert.equal(copyName('', 0, 2), 'Bild (1)');
});

test('die Namen sind eindeutig', () => {
  const names = copyOrder(2, 20).map((_, i) => copyName('x.png', i, 20));
  assert.equal(new Set(names).size, names.length);
});

test('Höchstens MAX_COPIES auf einmal', () => {
  assert.equal(MAX_COPIES, 1000);
});

test('die Anzahl kommt genau an: 1000, 500 und 270 Kopien', () => {
  for (const amount of [1000, 500, 270, 1]) {
    const order = copyOrder(1, amount);
    assert.equal(order.length, amount, `${amount} Kopien`);
    assert.ok(order.every((i) => i === 0), `${amount} Kopien zeigen auf dasselbe Bild`);
  }
});

test('auch bei mehreren Bildern bleibt die Anzahl exakt', () => {
  const order = copyOrder(7, 270);
  assert.equal(order.length, 270);
  assert.equal(order[269], 269 % 7, 'letzte Kopie liegt am richtigen Bild');
});

test('1000 Kopien heißen alle etwas anderes', () => {
  const names = Array.from({ length: 1000 }, (_, i) => copyName('foto.jpg', i, 1000));
  assert.equal(names[0], 'foto (1).jpg');
  assert.equal(names[999], 'foto (1000).jpg');
  assert.equal(new Set(names).size, 1000);
});
