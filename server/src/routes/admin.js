'use strict';
const crypto = require('crypto');
const express = require('express');
const { esc, rupiah, fmtTime, page } = require('../html');

module.exports = function adminRoutes({ db, config, orders, webhooks, parser }) {
  const r = express.Router();

  const safeEq = (a, b) => {
    const A = Buffer.from(a), B = Buffer.from(b);
    return A.length === B.length && crypto.timingSafeEqual(A, B);
  };

  // Basic auth
  r.use((req, res, next) => {
    const m = (req.get('Authorization') || '').match(/^Basic\s+(.+)$/i);
    const [u, ...p] = m ? Buffer.from(m[1], 'base64').toString().split(':') : [];
    if (m && safeEq(u || '', config.adminUser) & safeEq(p.join(':'), config.adminPass)) return next();
    res.set('WWW-Authenticate', 'Basic realm="QRIS Gateway"').status(401).send('Login diperlukan');
  });

  // Lindungi form POST dari situs lain (CSRF): Origin/Referer harus host yang sama.
  r.use((req, res, next) => {
    if (req.method !== 'POST') return next();
    const src = req.get('Origin') || req.get('Referer') || '';
    try {
      if (new URL(src).host === req.get('Host')) return next();
    } catch (_) {}
    res.status(403).send('Origin tidak valid');
  });

  const badge = (s) => `<span class="badge ${esc(s)}">${esc(s)}</span>`;
  const nav = `<nav class="card" style="padding:12px 20px"><b style="margin-right:20px">QRIS Gateway</b>
    <a href="/admin">Order</a><a href="/admin/notifications">Notifikasi</a><a href="/admin/webhooks">Webhook</a></nav>`;
  const layout = (title, body) => page(title, `<main>${nav}${body}</main>`);
  const back = (req) => req.get('Referer') || '/admin';

  r.get('/', (req, res) => {
    const status = ['pending', 'paid', 'expired', 'cancelled'].includes(req.query.status) ? req.query.status : null;
    const q = (req.query.q || '').trim();
    const where = [], args = [];
    if (status) { where.push('status = ?'); args.push(status); }
    if (q) { where.push('(id LIKE ? OR reference LIKE ? OR CAST(total AS TEXT) = ?)'); args.push(`%${q}%`, `%${q}%`, q); }
    const rows = db.prepare(`SELECT * FROM orders ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY created_at DESC LIMIT 200`).all(...args);

    // Awal hari ini dalam WIB (UTC+7, tanpa daylight saving)
    const DAY = 86_400_000, WIB = 7 * 3_600_000;
    const since = Math.floor((Date.now() + WIB) / DAY) * DAY - WIB;
    const today = db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(total),0) s FROM orders WHERE status='paid' AND paid_at >= ?`).get(since);
    const pending = db.prepare(`SELECT COUNT(*) n FROM orders WHERE status='pending'`).get();
    const unmatched = db.prepare(`SELECT COUNT(*) n FROM notifications WHERE status IN ('unmatched','ambiguous')`).get();
    const failedWh = db.prepare(`SELECT COUNT(*) n FROM webhooks WHERE status='failed'`).get();

    const tr = rows.map((o) => `<tr>
      <td><a href="/pay/${esc(o.id)}" target="_blank">${esc(o.id)}</a><div class="muted">${esc(o.reference || '')} ${esc(o.description || '')}</div></td>
      <td>${rupiah(o.amount)}<div class="muted">+${o.unique_code}</div></td><td><b>${rupiah(o.total)}</b></td>
      <td>${badge(o.status)}${o.paid_via ? `<div class="muted">${esc(o.paid_via)}</div>` : ''}</td>
      <td>${fmtTime(o.created_at)}<div class="muted">${o.paid_at ? 'lunas ' + fmtTime(o.paid_at) : 'exp ' + fmtTime(o.expires_at)}</div></td>
      <td>${['pending', 'expired'].includes(o.status) ? `<form class="inline" method="post" action="/admin/orders/${esc(o.id)}/paid" onsubmit="return confirm('Tandai lunas secara manual?')"><button>Tandai lunas</button></form>` : ''}
          ${o.status === 'pending' ? `<form class="inline" method="post" action="/admin/orders/${esc(o.id)}/cancel"><button>Batalkan</button></form>` : ''}</td></tr>`).join('');

    res.send(layout('Order', `
      <div class="stats">
        <div class="card stat"><span class="muted">Lunas hari ini</span><b>${rupiah(today.s)}</b><span class="muted">${today.n} transaksi</span></div>
        <div class="card stat"><span class="muted">Menunggu bayar</span><b>${pending.n}</b></div>
        <div class="card stat"><span class="muted">Notifikasi belum cocok</span><b>${unmatched.n}</b><a class="muted" href="/admin/notifications?status=unmatched">lihat</a></div>
        <div class="card stat"><span class="muted">Webhook gagal</span><b>${failedWh.n}</b><a class="muted" href="/admin/webhooks?status=failed">lihat</a></div>
      </div>
      <div class="card"><h2>Buat order tes</h2>
        <form method="post" action="/admin/orders">
          <input name="amount" type="number" min="1" placeholder="Nominal (Rp)" required>
          <input name="description" placeholder="Keterangan">
          <button class="primary">Buat &amp; buka checkout</button>
        </form></div>
      <div class="card"><h1>Order</h1>
        <form method="get" style="margin-bottom:10px">
          <select name="status"><option value="">Semua status</option>${['pending', 'paid', 'expired', 'cancelled'].map((s) => `<option ${s === status ? 'selected' : ''}>${s}</option>`).join('')}</select>
          <input name="q" value="${esc(q)}" placeholder="ID, referensi, atau total persis"><button>Cari</button>
        </form>
        <table><tr><th>Order</th><th>Nominal</th><th>Total</th><th>Status</th><th>Waktu (WIB)</th><th></th></tr>${tr || '<tr><td colspan="6" class="muted">Belum ada order</td></tr>'}</table>
      </div>`));
  });

  r.post('/orders', async (req, res, next) => {
    try {
      const o = await orders.create({ amount: req.body.amount, description: req.body.description || 'Order tes', reference: 'dashboard' });
      res.redirect(`/pay/${o.id}`);
    } catch (e) { next(e); }
  });

  r.post('/orders/:id/paid', (req, res) => {
    orders.markPaid(req.params.id, { via: 'manual' });
    res.redirect(back(req));
  });

  r.post('/orders/:id/cancel', (req, res) => {
    orders.cancel(req.params.id);
    res.redirect(back(req));
  });

  r.get('/notifications', (req, res) => {
    const status = ['matched', 'unmatched', 'ambiguous', 'ignored'].includes(req.query.status) ? req.query.status : null;
    const rows = db.prepare(`SELECT * FROM notifications ${status ? 'WHERE status = ?' : ''} ORDER BY id DESC LIMIT 200`).all(...(status ? [status] : []));
    const tr = rows.map((n) => `<tr>
      <td>${fmtTime(n.received_at)}<div class="muted">${esc(n.device_id)}</div></td>
      <td>${esc(n.package)}</td><td><b>${esc(n.title)}</b><div>${esc(n.text)}</div></td>
      <td>${n.amount ? rupiah(n.amount) : '-'}</td>
      <td>${badge(n.status)}<div class="muted">${esc(n.note || '')}</div>${n.order_id ? `<a href="/pay/${esc(n.order_id)}">${esc(n.order_id)}</a>` : ''}</td>
      <td>${['unmatched', 'ambiguous'].includes(n.status) ? `<form method="post" action="/admin/notifications/${n.id}/assign"><input name="order_id" placeholder="ord_..." size="14" required><button>Cocokkan</button></form>` : ''}</td></tr>`).join('');
    res.send(layout('Notifikasi', `<div class="card"><h1>Notifikasi dari HP</h1>
      <p class="muted">Semua notifikasi yang dikirim aplikasi Android. "unmatched" = uang masuk tapi tidak ada order dengan nominal persis itu (misalnya pembeli salah nominal). Cocokkan manual kalau perlu.</p>
      <form method="get" style="margin-bottom:10px"><select name="status"><option value="">Semua</option>${['matched', 'unmatched', 'ambiguous', 'ignored'].map((s) => `<option ${s === status ? 'selected' : ''}>${s}</option>`).join('')}</select><button>Filter</button>
      </form><form method="post" action="/admin/parsers/reload" style="margin-bottom:10px"><button>Muat ulang parsers.json</button></form>
      <table><tr><th>Diterima</th><th>Aplikasi</th><th>Isi</th><th>Nominal</th><th>Status</th><th></th></tr>${tr || '<tr><td colspan="6" class="muted">Belum ada notifikasi</td></tr>'}</table></div>`));
  });

  r.post('/notifications/:id/assign', (req, res) => {
    const n = db.prepare('SELECT * FROM notifications WHERE id = ?').get(req.params.id);
    const orderId = String(req.body.order_id || '').trim();
    if (n && orders.get(orderId) && orders.markPaid(orderId, { via: 'manual', notificationId: n.id })) {
      db.prepare(`UPDATE notifications SET status='matched', order_id=?, note='dicocokkan manual' WHERE id=?`).run(orderId, n.id);
    }
    res.redirect(back(req));
  });

  r.post('/parsers/reload', (req, res) => {
    parser.load();
    res.redirect(back(req));
  });

  r.get('/webhooks', (req, res) => {
    const status = ['pending', 'delivered', 'failed'].includes(req.query.status) ? req.query.status : null;
    const rows = db.prepare(`SELECT * FROM webhooks ${status ? 'WHERE status = ?' : ''} ORDER BY id DESC LIMIT 200`).all(...(status ? [status] : []));
    const tr = rows.map((w) => `<tr><td>${fmtTime(w.created_at)}</td><td>${esc(w.event)}<div class="muted">${esc(w.order_id)}</div></td>
      <td>${esc(w.url)}</td><td>${badge(w.status)}<div class="muted">${w.attempts}x ${esc(w.last_error || '')}</div></td>
      <td>${w.status !== 'delivered' ? `<form method="post" action="/admin/webhooks/${w.id}/retry"><button>Kirim ulang</button></form>` : ''}</td></tr>`).join('');
    res.send(layout('Webhook', `<div class="card"><h1>Webhook</h1>
      <table><tr><th>Dibuat</th><th>Event</th><th>URL</th><th>Status</th><th></th></tr>${tr || '<tr><td colspan="5" class="muted">Belum ada webhook</td></tr>'}</table></div>`));
  });

  r.post('/webhooks/:id/retry', async (req, res) => {
    await webhooks.retry(Number(req.params.id));
    res.redirect(back(req));
  });

  return r;
};
