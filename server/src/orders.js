'use strict';
const crypto = require('crypto');

const MIN = 60 * 1000;

function newId() {
  // ID pendek yang aman dipakai di URL, mis. "ord_k3J9xQ2mT8pL"
  return 'ord_' + crypto.randomBytes(9).toString('base64url');
}

class OrderService {
  constructor({ db, config, methods, webhooks }) {
    this.db = db;
    this.config = config;
    this.methods = methods;
    this.webhooks = webhooks;
  }

  publicOrder(o, extra = {}) {
    if (!o) return null;
    const pd = o.payment_data ? JSON.parse(o.payment_data) : {};
    const iso = (t) => (t ? new Date(t).toISOString() : null);
    return {
      id: o.id,
      reference: o.reference,
      description: o.description,
      method: o.method,
      amount: o.amount,
      unique_code: o.unique_code,
      total: o.total,
      status: o.status,
      created_at: iso(o.created_at),
      expires_at: iso(o.expires_at),
      paid_at: iso(o.paid_at),
      paid_via: o.paid_via,
      checkout_url: `${this.config.baseUrl}/pay/${o.id}`,
      ...(extra.includePayment ? { payment: pd } : {}),
    };
  }

  get(id) {
    return this.db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
  }

  /** Total nominal yang sedang "dipakai": order pending + order kedaluwarsa yang masih dalam masa tenggang. */
  busyTotals(now) {
    const rows = this.db
      .prepare(
        `SELECT total FROM orders
         WHERE status = 'pending' OR (status = 'expired' AND expires_at > ?)`
      )
      .all(now - this.config.lateGraceMinutes * MIN);
    return new Set(rows.map((r) => r.total));
  }

  pickUniqueCode(amount, now) {
    const busy = this.busyTotals(now);
    const free = [];
    for (let c = this.config.uniqueMin; c <= this.config.uniqueMax; c++) {
      if (!busy.has(amount + c)) free.push(c);
    }
    if (!free.length) {
      const err = new Error('Semua kode unik untuk nominal ini sedang dipakai, coba lagi sebentar lagi');
      err.status = 503;
      throw err;
    }
    return free[crypto.randomInt(free.length)];
  }

  async create({ amount, method = 'qris', reference, description, callback_url, return_url, expires_in_minutes }) {
    const m = this.methods[method];
    if (!m) throw Object.assign(new Error(`Metode "${method}" tidak tersedia`), { status: 400 });
    amount = Number(amount);
    if (!Number.isInteger(amount) || amount < 1 || amount > 10_000_000_000) {
      throw Object.assign(new Error('amount harus bilangan bulat rupiah > 0'), { status: 400 });
    }
    for (const [k, v] of Object.entries({ callback_url, return_url })) {
      if (v && !/^https?:\/\//i.test(v)) throw Object.assign(new Error(`${k} harus URL http(s)`), { status: 400 });
    }
    const ttl = Math.min(Math.max(parseInt(expires_in_minutes || this.config.orderTtlMinutes, 10) || 15, 1), 24 * 60);
    const now = Date.now();

    // Pilih kode unik + simpan dalam satu transaksi supaya dua request bersamaan tidak dapat nominal sama.
    const order = this.db.transaction(() => {
      const unique = m.usesUniqueCode ? this.pickUniqueCode(amount, now) : 0;
      const o = {
        id: newId(),
        reference: reference ? String(reference).slice(0, 100) : null,
        description: description ? String(description).slice(0, 200) : null,
        method,
        amount,
        unique_code: unique,
        total: amount + unique,
        status: 'pending',
        callback_url: callback_url || null,
        return_url: return_url || null,
        created_at: now,
        expires_at: now + ttl * MIN,
      };
      this.db
        .prepare(
          `INSERT INTO orders (id, reference, description, method, amount, unique_code, total, status,
             callback_url, return_url, created_at, expires_at)
           VALUES (@id, @reference, @description, @method, @amount, @unique_code, @total, @status,
             @callback_url, @return_url, @created_at, @expires_at)`
        )
        .run(o);
      return o;
    })();

    const paymentData = await m.createPayment(order);
    this.db.prepare('UPDATE orders SET payment_data = ? WHERE id = ?').run(JSON.stringify(paymentData), order.id);
    return this.get(order.id);
  }

  /** Tandai lunas. Order kedaluwarsa tetap boleh dilunasi (pembayaran telat). */
  markPaid(id, { via, notificationId = null } = {}) {
    const res = this.db
      .prepare(
        `UPDATE orders SET status = 'paid', paid_at = ?, paid_via = ?, notification_id = ?
         WHERE id = ? AND status IN ('pending', 'expired')`
      )
      .run(Date.now(), via, notificationId, id);
    if (res.changes) this.emit('order.paid', this.get(id));
    return res.changes > 0;
  }

  cancel(id) {
    const res = this.db.prepare(`UPDATE orders SET status = 'cancelled' WHERE id = ? AND status = 'pending'`).run(id);
    return res.changes > 0;
  }

  expireDue() {
    const now = Date.now();
    const due = this.db.prepare(`SELECT id FROM orders WHERE status = 'pending' AND expires_at <= ?`).all(now);
    for (const { id } of due) {
      const r = this.db.prepare(`UPDATE orders SET status = 'expired' WHERE id = ? AND status = 'pending'`).run(id);
      if (r.changes) this.emit('order.expired', this.get(id));
    }
    return due.length;
  }

  /** Cari order untuk nominal yang masuk. */
  findCandidates(total, at) {
    return this.db
      .prepare(
        `SELECT * FROM orders
         WHERE total = ? AND created_at <= ?
           AND (status = 'pending' OR (status = 'expired' AND expires_at > ?))
         ORDER BY created_at ASC`
      )
      .all(total, at + MIN, at - this.config.lateGraceMinutes * MIN);
  }

  emit(event, order) {
    if (this.webhooks) this.webhooks.enqueue(event, order, this.publicOrder(order));
  }
}

module.exports = { OrderService };
