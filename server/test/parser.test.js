'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { parseRupiah, NotificationParser } = require('../src/parser');

test('parseRupiah berbagai format', () => {
  assert.strictEqual(parseRupiah('10.123'), 10123);
  assert.strictEqual(parseRupiah('10.123,00'), 10123);
  assert.strictEqual(parseRupiah('10,123.00'), 10123);
  assert.strictEqual(parseRupiah('1.000.000'), 1000000);
  assert.strictEqual(parseRupiah('500'), 500);
  assert.strictEqual(parseRupiah('25.000.'), 25000);
  assert.strictEqual(parseRupiah(''), null);
});

const parser = new NotificationParser(path.join(__dirname, '..', 'parsers.json'));

test('notifikasi uang masuk DANA terbaca', () => {
  const r = parser.parse({ package: 'id.dana', title: 'Pembayaran Diterima', text: 'Kamu menerima Rp10.123 dari pembayaran QRIS' });
  assert.strictEqual(r.amount, 10123);
});

test('notifikasi uang keluar diabaikan', () => {
  const r = parser.parse({ package: 'id.dana', title: 'Transaksi berhasil', text: 'Kamu membayar Rp10.123 ke Toko X' });
  assert.strictEqual(r.amount, null);
});

test('paket tidak dikenal diabaikan', () => {
  assert.strictEqual(parser.parse({ package: 'com.whatsapp', title: 'Rp10.000 masuk', text: '' }).amount, null);
});
