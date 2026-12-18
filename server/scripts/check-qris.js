// Jalankan: node scripts/check-qris.js "<payload QRIS statis>" [nominal]
const qris = require('../src/qris');
const [payload, amount] = process.argv.slice(2);
if (!payload) { console.error('Pakai: node scripts/check-qris.js "<payload>" [nominal]'); process.exit(1); }
try {
  console.log('Info:', qris.info(payload));
  if (amount) console.log('QRIS dinamis:', qris.toDynamic(payload, parseInt(amount, 10)));
} catch (e) { console.error('Gagal:', e.message); process.exit(1); }
