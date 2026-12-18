'use strict';
const express = require('express');
const { open } = require('./db');
const loadMethods = require('./methods');
const { OrderService } = require('./orders');
const { WebhookService } = require('./webhooks');
const { NotificationParser } = require('./parser');
const { Matcher } = require('./matcher');

function createApp(config) {
  const db = open(config.dbPath);
  const methods = loadMethods(config);
  const webhooks = new WebhookService({ db, config });
  const orders = new OrderService({ db, config, methods, webhooks });
  const parser = new NotificationParser(config.parsersFile);
  const matcher = new Matcher({ db, orders, parser });
  const ctx = { db, config, methods, webhooks, orders, parser, matcher };

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', true);
  app.use(express.json({ limit: '32kb', verify: (req, _res, buf) => { req.rawBody = buf; } }));
  app.use(express.urlencoded({ extended: false, limit: '32kb' }));

  app.get('/', (_req, res) => res.redirect('/admin'));
  app.get('/health', (_req, res) => res.json({ ok: true }));
  app.use('/api/device', require('./routes/device')(ctx));
  app.use('/api', require('./routes/api')(ctx));
  app.use('/pay', require('./routes/pay')(ctx));
  app.use('/admin', require('./routes/admin')(ctx));

  app.use((err, req, res, _next) => {
    const status = err.status || 500;
    if (status >= 500) console.error(err);
    if (req.path.startsWith('/api')) return res.status(status).json({ error: err.message });
    res.status(status).send(`<p>${String(err.message).replace(/</g, '&lt;')}</p><p><a href="javascript:history.back()">Kembali</a></p>`);
  });

  // Tugas latar: kedaluwarsakan order dan kirim ulang webhook.
  ctx.startJobs = () => {
    const t1 = setInterval(() => orders.expireDue(), 15_000);
    const t2 = setInterval(() => webhooks.processDue().catch((e) => console.error('[webhook]', e)), 5_000);
    return () => { clearInterval(t1); clearInterval(t2); };
  };

  return { app, ...ctx };
}

module.exports = { createApp };
