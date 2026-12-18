'use strict';
const fs = require('fs');

// Ubah teks nominal "10.123", "10.123,00", "10,123.00", "1.000.000" menjadi integer rupiah.
function parseRupiah(raw) {
  if (!raw) return null;
  let s = String(raw).trim().replace(/[.,]+$/, '');
  // Dua digit di belakang pemisah terakhir = sen, buang.
  s = s.replace(/[.,]\d{2}$/, '');
  const digits = s.replace(/[^0-9]/g, '');
  if (!digits) return null;
  const n = parseInt(digits, 10);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

class NotificationParser {
  constructor(file) {
    this.file = file;
    this.load();
  }

  load() {
    const json = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    this.rules = json.rules.map((r) => ({
      ...r,
      re: new RegExp(r.amountRegex, 'i'),
      mustMatch: (r.mustMatch || []).map((w) => w.toLowerCase()),
      mustNotMatch: (r.mustNotMatch || []).map((w) => w.toLowerCase()),
    }));
  }

  /** @returns {{amount:number|null, rule:string|null, reason:string}} */
  parse({ package: pkg, title, text }) {
    const rule = this.rules.find((r) => r.packages.includes(pkg));
    if (!rule) return { amount: null, rule: null, reason: `paket ${pkg} tidak ada di parsers.json` };
    const full = `${title || ''}\n${text || ''}`;
    const lower = full.toLowerCase();
    if (rule.mustNotMatch.some((w) => lower.includes(w))) {
      return { amount: null, rule: rule.name, reason: 'terdeteksi sebagai uang keluar' };
    }
    if (rule.mustMatch.length && !rule.mustMatch.some((w) => lower.includes(w))) {
      return { amount: null, rule: rule.name, reason: 'tidak ada kata kunci uang masuk' };
    }
    const m = full.match(rule.re);
    const amount = m ? parseRupiah(m[1]) : null;
    if (!amount) return { amount: null, rule: rule.name, reason: 'nominal tidak ditemukan' };
    return { amount, rule: rule.name, reason: 'ok' };
  }
}

module.exports = { parseRupiah, NotificationParser };
