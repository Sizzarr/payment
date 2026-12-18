'use strict';
const crypto = require('crypto');
const express = require('express');

const MAX_SKEW_SEC = 300;

module.exports = function deviceRoutes({ db, config, matcher }) {
  const r = express.Router();

  // Verifikasi HMAC: X-Signature = hex(HMAC_SHA256(DEVICE_SECRET, X-Timestamp + "." + rawBody))
  r.use((req, res, next) => {
    const ts = req.get('X-Timestamp') || '';
    const sig = (req.get('X-Signature') || '').toLowerCase();
    const deviceId = req.get('X-Device-Id') || '';
    if (!/^\d{9,11}$/.test(ts) || !/^[0-9a-f]{64}$/.test(sig) || !deviceId) {
      return res.status(401).json({ error: 'header tanda tangan tidak lengkap' });
    }
    if (Math.abs(Date.now() / 1000 - Number(ts)) > MAX_SKEW_SEC) {
      return res.status(401).json({ error: 'jam HP dan server selisih lebih dari 5 menit' });
    }
    const expected = crypto
      .createHmac('sha256', config.deviceSecret)
      .update(`${ts}.${req.rawBody ? req.rawBody.toString('utf8') : ''}`)
      .digest('hex');
    if (!crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(sig))) {
      return res.status(401).json({ error: 'tanda tangan salah (cek DEVICE_SECRET)' });
    }
    // Cegah replay: tanda tangan yang sama hanya boleh dipakai sekali.
    db.prepare('DELETE FROM device_nonces WHERE seen_at < ?').run(Date.now() - 2 * MAX_SKEW_SEC * 1000);
    const fresh = db.prepare('INSERT OR IGNORE INTO device_nonces (signature, seen_at) VALUES (?, ?)').run(sig, Date.now());
    if (!fresh.changes) return res.status(409).json({ error: 'request ganda' });
    req.deviceId = deviceId.slice(0, 64);
    next();
  });

  r.post('/ping', (req, res) => res.json({ ok: true, server_time: Date.now() }));

  r.post('/notification', (req, res) => {
    const b = req.body || {};
    if (!b.key || !b.package) return res.status(400).json({ error: 'key dan package wajib' });
    const result = matcher.handle({
      deviceId: req.deviceId,
      key: String(b.key).slice(0, 200),
      pkg: String(b.package).slice(0, 100),
      title: b.title ? String(b.title).slice(0, 500) : '',
      text: b.text ? String(b.text).slice(0, 2000) : '',
      postedAt: Number(b.posted_at),
    });
    res.json({ ok: true, ...result });
  });

  return r;
};
