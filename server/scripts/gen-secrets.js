// Jalankan: node scripts/gen-secrets.js  -> salin hasilnya ke .env
const c = require('crypto');
const r = (n) => c.randomBytes(n).toString('base64url');
console.log(`API_KEY=${r(24)}\nDEVICE_SECRET=${r(32)}\nWEBHOOK_SECRET=${r(32)}\nADMIN_PASS=${r(12)}`);
