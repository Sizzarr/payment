'use strict';
const crypto = require('crypto');
const express = require('express');

module.exports = function apiRoutes({ config, orders }) {
  const r = express.Router();
  const keyBuf = Buffer.from(config.apiKey);

  r.use((req, res, next) => {
    const m = (req.get('Authorization') || '').match(/^Bearer\s+(.+)$/i);
    const given = Buffer.from(m ? m[1].trim() : '');
    if (given.length !== keyBuf.length || !crypto.timingSafeEqual(given, keyBuf)) {
      return res.status(401).json({ error: 'API key salah' });
    }
    next();
  });

  r.post('/orders', async (req, res, next) => {
    try {
      const o = await orders.create(req.body || {});
      res.status(201).json(orders.publicOrder(o, { includePayment: true }));
    } catch (e) {
      next(e);
    }
  });

  r.get('/orders/:id', (req, res) => {
    const o = orders.get(req.params.id);
    if (!o) return res.status(404).json({ error: 'order tidak ditemukan' });
    res.json(orders.publicOrder(o, { includePayment: req.query.include_payment === '1' }));
  });

  r.post('/orders/:id/cancel', (req, res) => {
    const ok = orders.cancel(req.params.id);
    if (!ok) return res.status(409).json({ error: 'order tidak bisa dibatalkan (bukan pending)' });
    res.json(orders.publicOrder(orders.get(req.params.id)));
  });

  return r;
};
