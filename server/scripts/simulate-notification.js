// Uji tanpa HP: kirim notifikasi palsu "uang masuk" ke server, persis seperti aplikasi Android.
// Pakai: node scripts/simulate-notification.js <nominal> [package]
// Membaca BASE_URL dan DEVICE_SECRET dari .env
const crypto = require('crypto');
const { config } = require('../src/config');
const [amount, pkg = 'id.dana'] = process.argv.slice(2);
if (!amount) { console.error('Pakai: node scripts/simulate-notification.js <nominal> [package]'); process.exit(1); }
const body = JSON.stringify({
  key: 'sim-' + crypto.randomUUID(),
  package: pkg,
  title: 'Pembayaran Diterima',
  text: `Kamu menerima Rp${Number(amount).toLocaleString('id-ID')} dari pembayaran QRIS`,
  posted_at: Date.now(),
});
const ts = Math.floor(Date.now() / 1000).toString();
const sig = crypto.createHmac('sha256', config.deviceSecret).update(`${ts}.${body}`).digest('hex');
fetch(`${config.baseUrl}/api/device/notification`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'X-Device-Id': 'simulator', 'X-Timestamp': ts, 'X-Signature': sig },
  body,
}).then(async (r) => console.log(r.status, await r.text())).catch((e) => console.error(e.message));
