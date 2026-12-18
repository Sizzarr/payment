'use strict';

// Terima notifikasi dari HP, baca nominal, cocokkan dengan order.
class Matcher {
  constructor({ db, orders, parser }) {
    this.db = db;
    this.orders = orders;
    this.parser = parser;
  }

  handle({ deviceId, key, pkg, title, text, postedAt }) {
    const now = Date.now();
    const at = Number.isFinite(postedAt) && Math.abs(now - postedAt) < 24 * 3600 * 1000 ? postedAt : now;
    const parsed = this.parser.parse({ package: pkg, title, text });

    return this.db.transaction(() => {
      const ins = this.db
        .prepare(
          `INSERT OR IGNORE INTO notifications (device_id, notif_key, package, title, text, posted_at, received_at, amount, status, note)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ignored', ?)`
        )
        .run(deviceId, key, pkg, title || null, text || null, at, now, parsed.amount, parsed.reason);
      if (!ins.changes) return { duplicate: true };
      const notifId = ins.lastInsertRowid;
      const setStatus = (status, orderId = null, note = parsed.reason) =>
        this.db.prepare('UPDATE notifications SET status=?, order_id=?, note=? WHERE id=?').run(status, orderId, note, notifId);

      if (!parsed.amount) return { notification_id: notifId, status: 'ignored', reason: parsed.reason };

      const candidates = this.orders.findCandidates(parsed.amount, at);
      if (candidates.length === 1) {
        const o = candidates[0];
        this.orders.markPaid(o.id, { via: 'notification', notificationId: notifId });
        setStatus('matched', o.id, o.status === 'expired' ? 'dibayar setelah kedaluwarsa (masih masa tenggang)' : 'ok');
        return { notification_id: notifId, status: 'matched', order_id: o.id, amount: parsed.amount };
      }
      if (candidates.length > 1) {
        setStatus('ambiguous', null, `ada ${candidates.length} order dengan nominal sama, cek manual di dashboard`);
        return { notification_id: notifId, status: 'ambiguous', amount: parsed.amount };
      }
      setStatus('unmatched', null, 'tidak ada order pending dengan nominal ini');
      return { notification_id: notifId, status: 'unmatched', amount: parsed.amount };
    })();
  }
}

module.exports = { Matcher };
