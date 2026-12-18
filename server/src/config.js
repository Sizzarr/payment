'use strict';
const fs = require('fs');
const path = require('path');

// Muat .env sederhana tanpa dependensi tambahan.
const envFile = path.join(__dirname, '..', '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

const env = (k, d) => (process.env[k] !== undefined && process.env[k] !== '' ? process.env[k] : d);
const int = (k, d) => parseInt(env(k, d), 10);

const config = {
  port: int('PORT', '3000'),
  baseUrl: env('BASE_URL', 'http://localhost:3000').replace(/\/$/, ''),
  dbPath: env('DB_PATH', path.join(__dirname, '..', 'data', 'gateway.db')),
  qrisStatic: env('QRIS_STATIC', ''),
  apiKey: env('API_KEY', ''),
  deviceSecret: env('DEVICE_SECRET', ''),
  webhookUrl: env('WEBHOOK_URL', ''),
  webhookSecret: env('WEBHOOK_SECRET', ''),
  adminUser: env('ADMIN_USER', 'admin'),
  adminPass: env('ADMIN_PASS', ''),
  orderTtlMinutes: int('ORDER_TTL_MINUTES', '15'),
  lateGraceMinutes: int('LATE_GRACE_MINUTES', '10'),
  uniqueMin: int('UNIQUE_MIN', '1'),
  uniqueMax: int('UNIQUE_MAX', '999'),
  parsersFile: env('PARSERS_FILE', path.join(__dirname, '..', 'parsers.json')),
};

function check() {
  const missing = ['qrisStatic', 'apiKey', 'deviceSecret', 'adminPass'].filter((k) => !config[k]);
  if (missing.length) {
    throw new Error(`Konfigurasi belum lengkap di .env: ${missing.join(', ')}`);
  }
}

module.exports = { config, check };
