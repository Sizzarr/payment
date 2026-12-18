'use strict';
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

function open(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(`
    CREATE TABLE IF NOT EXISTS orders (
      id            TEXT PRIMARY KEY,
      reference     TEXT,
      description   TEXT,
      method        TEXT NOT NULL,
      amount        INTEGER NOT NULL,          -- nominal asli dari aplikasi kamu
      unique_code   INTEGER NOT NULL DEFAULT 0,
      total         INTEGER NOT NULL,          -- nominal yang harus dibayar persis
      status        TEXT NOT NULL,             -- pending | paid | expired | cancelled
      payment_data  TEXT,                      -- JSON khusus metode (mis. payload QRIS)
      callback_url  TEXT,
      return_url    TEXT,
      created_at    INTEGER NOT NULL,
      expires_at    INTEGER NOT NULL,
      paid_at       INTEGER,
      paid_via      TEXT,                      -- notification | manual
      notification_id INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_orders_status_total ON orders(status, total);
    CREATE INDEX IF NOT EXISTS idx_orders_reference ON orders(reference);

    CREATE TABLE IF NOT EXISTS notifications (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      device_id    TEXT NOT NULL,
      notif_key    TEXT NOT NULL,
      package      TEXT NOT NULL,
      title        TEXT,
      text         TEXT,
      posted_at    INTEGER,
      received_at  INTEGER NOT NULL,
      amount       INTEGER,
      status       TEXT NOT NULL,              -- matched | unmatched | ambiguous | ignored
      order_id     TEXT,
      note         TEXT,
      UNIQUE(device_id, notif_key)
    );

    CREATE TABLE IF NOT EXISTS webhooks (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id     TEXT NOT NULL,
      url          TEXT NOT NULL,
      event        TEXT NOT NULL,
      body         TEXT NOT NULL,
      attempts     INTEGER NOT NULL DEFAULT 0,
      next_try_at  INTEGER NOT NULL,
      status       TEXT NOT NULL,              -- pending | delivered | failed
      last_error   TEXT,
      created_at   INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS device_nonces (
      signature    TEXT PRIMARY KEY,
      seen_at      INTEGER NOT NULL
    );
  `);
  return db;
}

module.exports = { open };
