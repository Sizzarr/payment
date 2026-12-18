'use strict';
const test = require('node:test');
const assert = require('node:assert');
const qris = require('../src/qris');
const { sampleStatic } = require('./helpers');

test('CRC16-CCITT-FALSE sesuai nilai standar', () => {
  assert.strictEqual(qris.crc16ccitt('123456789'), '29B1');
});

test('validasi menolak CRC salah', () => {
  const p = sampleStatic();
  assert.throws(() => qris.validate(p.slice(0, -4) + '0000'), /CRC tidak cocok/);
});

test('toDynamic: tag 01 jadi 12, tag 54 sebelum 58, CRC valid', () => {
  const dyn = qris.toDynamic(sampleStatic(), 10123);
  const tags = qris.validate(dyn);
  const ids = tags.map((t) => t.id);
  assert.strictEqual(tags.find((t) => t.id === '01').value, '12');
  assert.strictEqual(tags.find((t) => t.id === '54').value, '10123');
  assert.strictEqual(ids.indexOf('54'), ids.indexOf('53') + 1);
  assert.strictEqual(ids.indexOf('58'), ids.indexOf('54') + 1);
  // Bagian merchant (tag 26, 51, 59) tidak berubah
  const orig = qris.validate(sampleStatic());
  for (const id of ['26', '51', '59', '60']) {
    assert.strictEqual(tags.find((t) => t.id === id).value, orig.find((t) => t.id === id).value);
  }
});

test('toDynamic menghapus tag tip dan bisa dipakai ulang pada payload dinamis', () => {
  const dyn = qris.toDynamic(sampleStatic({ withTip: true }), 5000);
  const ids = qris.validate(dyn).map((t) => t.id);
  assert.ok(!ids.includes('55') && !ids.includes('57'));
  const again = qris.toDynamic(dyn, 7000);
  assert.strictEqual(qris.validate(again).filter((t) => t.id === '54').length, 1);
  assert.strictEqual(qris.info(again).amount, '7000');
});

test('toDynamic menolak nominal tidak valid', () => {
  assert.throws(() => qris.toDynamic(sampleStatic(), 0));
  assert.throws(() => qris.toDynamic(sampleStatic(), 10.5));
});
