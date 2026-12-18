'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { createApp } = require('../src/app');
const { sign } = require('../src/webhooks');
const qris = require('../src/qris');
const { sampleStatic } = require('./helpers');

function setup() {
  const received = [];
  const hook = http.createServer((req, res) => {
    let b = '';
    req.on('data', (c) => (b += c));
    req.on('end', () => { received.push({ headers: req.headers, body: b }); res.end('ok'); });
  });
  return new Promise((resolve) => hook.listen(0, () => {
    const config = {
      port: 0, baseUrl: 'http://localhost', dbPath: ':memory:', qrisStatic: sampleStatic(),
      apiKey: 'test-api-key', deviceSecret: 'device-secret', webhookSecret: 'wh-secret',
      webhookUrl: `http://127.0.0.1:${hook.address().port}/hook`, adminUser: 'admin', adminPass: 'pw',
      orderTtlMinutes: 15, lateGraceMinutes: 10, uniqueMin: 1, uniqueMax: 999,
      parsersFile: path.join(__dirname, '..', 'parsers.json'),
    };
    const ctx = createApp(config);
    const server = ctx.app.listen(0, () => {
      const base = `http://127.0.0.1:${server.address().port}`;
      resolve({ ...ctx, base, received, close: () => { server.close(); hook.close(); } });
    });
  }));
}

const api = (base, p, body) =>
  fetch(base + p, { method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer test-api-key', 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });

function device(base, p, body, { secret = 'device-secret', ts = Math.floor(Date.now() / 1000) } = {}) {
  const raw = JSON.stringify(body);
  const sig = crypto.createHmac('sha256', secret).update(`${ts}.${raw}`).digest('hex');
  return fetch(base + '/api/device' + p, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Device-Id': 'hp1', 'X-Timestamp': String(ts), 'X-Signature': sig }, body: raw });
}

const notif = (amount, key = crypto.randomUUID()) => ({ key, package: 'id.dana', title: 'Pembayaran Diterima', text: `Kamu menerima Rp${amount.toLocaleString('id-ID')} via QRIS`, posted_at: Date.now() });

test('alur lengkap: order -> notifikasi -> lunas -> webhook', async () => {
  const g = await setup();
  try {
    const bad = await fetch(g.base + '/api/orders', { method: 'POST', headers: { Authorization: 'Bearer salah' } });
    assert.strictEqual(bad.status, 401);

    const res = await api(g.base, '/api/orders', { amount: 50000, reference: 'INV-1' });
    assert.strictEqual(res.status, 201);
    const o = await res.json();
    assert.ok(o.unique_code >= 1 && o.unique_code <= 999);
    assert.strictEqual(o.total, 50000 + o.unique_code);
    assert.strictEqual(qris.info(o.payment.qris_payload).amount, String(o.total));
    assert.match(o.payment.qr_image, /^data:image\/png;base64,/);

    // checkout page
    const page = await fetch(g.base + '/pay/' + o.id).then((r) => r.text());
    assert.ok(page.includes('Total yang harus dibayar'));

    // tanda tangan salah
    assert.strictEqual((await device(g.base, '/notification', notif(o.total), { secret: 'x' })).status, 401);
    // jam terlalu jauh
    assert.strictEqual((await device(g.base, '/notification', notif(o.total), { ts: Math.floor(Date.now() / 1000) - 3600 })).status, 401);

    const n = notif(o.total, 'k1');
    const r1 = await device(g.base, '/notification', n).then((r) => r.json());
    assert.strictEqual(r1.status, 'matched');
    assert.strictEqual(r1.order_id, o.id);

    // notifikasi sama dikirim ulang (tanda tangan baru) -> duplikat, tidak diproses ganda
    await new Promise((r) => setTimeout(r, 1100));
    const r2 = await device(g.base, '/notification', n).then((r) => r.json());
    assert.strictEqual(r2.duplicate, true);

    const after = await api(g.base, '/api/orders/' + o.id).then((r) => r.json());
    assert.strictEqual(after.status, 'paid');
    assert.strictEqual(after.paid_via, 'notification');

    await new Promise((r) => setTimeout(r, 200));
    assert.strictEqual(g.received.length, 1);
    const h = g.received[0];
    const body = JSON.parse(h.body);
    assert.strictEqual(body.event, 'order.paid');
    assert.strictEqual(body.data.id, o.id);
    assert.strictEqual(h.headers['x-gateway-signature'], 'sha256=' + sign('wh-secret', h.headers['x-gateway-timestamp'], h.body));
  } finally { g.close(); }
});

test('request device yang sama persis (replay) ditolak', async () => {
  const g = await setup();
  try {
    const ts = Math.floor(Date.now() / 1000);
    const body = notif(12345, 'replay');
    assert.strictEqual((await device(g.base, '/notification', body, { ts })).status, 200);
    assert.strictEqual((await device(g.base, '/notification', body, { ts })).status, 409);
  } finally { g.close(); }
});

test('nominal unik tidak bentrok untuk banyak order bernominal sama', async () => {
  const g = await setup();
  try {
    const totals = new Set();
    for (let i = 0; i < 200; i++) totals.add((await g.orders.create({ amount: 10000 })).total);
    assert.strictEqual(totals.size, 200);
  } finally { g.close(); }
});

test('slot kode unik habis -> 503', async () => {
  const g = await setup();
  try {
    g.config.uniqueMax = 3;
    for (let i = 0; i < 3; i++) await g.orders.create({ amount: 1000 });
    await assert.rejects(g.orders.create({ amount: 1000 }), (e) => e.status === 503);
  } finally { g.close(); }
});

test('nominal tidak cocok -> unmatched, bisa dicocokkan manual', async () => {
  const g = await setup();
  try {
    const o = await g.orders.create({ amount: 20000 });
    const r = await device(g.base, '/notification', notif(20000)).then((x) => x.json());
    assert.strictEqual(r.status, 'unmatched');
    assert.strictEqual(g.orders.get(o.id).status, 'pending');
  } finally { g.close(); }
});

test('pembayaran telat dalam masa tenggang tetap dicocokkan', async () => {
  const g = await setup();
  try {
    const o = await g.orders.create({ amount: 30000 });
    g.db.prepare('UPDATE orders SET expires_at = ? WHERE id = ?').run(Date.now() - 60_000, o.id);
    g.orders.expireDue();
    assert.strictEqual(g.orders.get(o.id).status, 'expired');
    // nominal yang masih dalam masa tenggang tidak dipakai order baru
    g.config.uniqueMin = o.unique_code; g.config.uniqueMax = o.unique_code;
    await assert.rejects(g.orders.create({ amount: 30000 }), (e) => e.status === 503);
    const r = await device(g.base, '/notification', notif(o.total)).then((x) => x.json());
    assert.strictEqual(r.status, 'matched');
    assert.strictEqual(g.orders.get(o.id).status, 'paid');
  } finally { g.close(); }
});

test('dashboard butuh login dan menolak POST dari situs lain', async () => {
  const g = await setup();
  try {
    assert.strictEqual((await fetch(g.base + '/admin')).status, 401);
    const auth = 'Basic ' + Buffer.from('admin:pw').toString('base64');
    assert.strictEqual((await fetch(g.base + '/admin', { headers: { Authorization: auth } })).status, 200);
    const csrf = await fetch(g.base + '/admin/orders', { method: 'POST', headers: { Authorization: auth, Origin: 'https://jahat.example', 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'amount=1000' });
    assert.strictEqual(csrf.status, 403);
    const ok = await fetch(g.base + '/admin/orders', { method: 'POST', redirect: 'manual', headers: { Authorization: auth, Origin: g.base, 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'amount=1000' });
    assert.strictEqual(ok.status, 302);
  } finally { g.close(); }
});
