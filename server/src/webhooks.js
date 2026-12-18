'use strict';
const crypto = require('crypto');

const BACKOFF_SEC = [0, 10, 30, 120, 600, 1800, 3600, 3 * 3600, 6 * 3600];

function sign(secret, timestamp, body) {
  return crypto.createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
}

class WebhookService {
  constructor({ db, config }) {
    this.db = db;
    this.config = config;
    this.running = false;
  }

  enqueue(event, order, data) {
    const url = order.callback_url || this.config.webhookUrl;
    if (!url) return;
    const body = JSON.stringify({ event, data });
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO webhooks (order_id, url, event, body, attempts, next_try_at, status, created_at)
         VALUES (?, ?, ?, ?, 0, ?, 'pending', ?)`
      )
      .run(order.id, url, event, body, now, now);
    setImmediate(() => this.processDue().catch((e) => console.error('[webhook]', e)));
  }

  async deliver(row) {
    const ts = Math.floor(Date.now() / 1000).toString();
    const headers = { 'Content-Type': 'application/json', 'User-Agent': 'qris-gateway/1.0', 'X-Gateway-Event': row.event, 'X-Gateway-Timestamp': ts };
    if (this.config.webhookSecret) headers['X-Gateway-Signature'] = 'sha256=' + sign(this.config.webhookSecret, ts, row.body);
    const res = await fetch(row.url, { method: 'POST', headers, body: row.body, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
  }

  async processDue() {
    if (this.running) return;
    this.running = true;
    try {
      const due = this.db
        .prepare(`SELECT * FROM webhooks WHERE status = 'pending' AND next_try_at <= ? ORDER BY id LIMIT 20`)
        .all(Date.now());
      for (const row of due) {
        const attempts = row.attempts + 1;
        try {
          await this.deliver(row);
          this.db.prepare(`UPDATE webhooks SET status='delivered', attempts=?, last_error=NULL WHERE id=?`).run(attempts, row.id);
        } catch (e) {
          const failed = attempts >= BACKOFF_SEC.length;
          const next = Date.now() + (BACKOFF_SEC[attempts] || 0) * 1000;
          this.db
            .prepare(`UPDATE webhooks SET status=?, attempts=?, next_try_at=?, last_error=? WHERE id=?`)
            .run(failed ? 'failed' : 'pending', attempts, next, String(e.message).slice(0, 300), row.id);
        }
      }
    } finally {
      this.running = false;
    }
  }

  retry(id) {
    this.db.prepare(`UPDATE webhooks SET status='pending', next_try_at=? WHERE id=?`).run(Date.now(), id);
    return this.processDue();
  }
}

module.exports = { WebhookService, sign };
