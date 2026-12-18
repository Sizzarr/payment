'use strict';
// Utilitas QRIS (EMVCo Merchant-Presented QR).
// Format TLV: ID (2 digit) + panjang (2 digit) + nilai.

function crc16ccitt(str) {
  // CRC-16/CCITT-FALSE: poly 0x1021, init 0xFFFF, tanpa refleksi.
  let crc = 0xffff;
  const buf = Buffer.from(str, 'utf8');
  for (const byte of buf) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function parseTLV(str) {
  const out = [];
  let i = 0;
  while (i < str.length) {
    if (i + 4 > str.length) throw new Error(`TLV terpotong di posisi ${i}`);
    const id = str.slice(i, i + 2);
    const len = parseInt(str.slice(i + 2, i + 4), 10);
    if (!/^\d{2}$/.test(id) || Number.isNaN(len)) throw new Error(`TLV tidak valid di posisi ${i}`);
    const value = str.slice(i + 4, i + 4 + len);
    if (value.length !== len) throw new Error(`Panjang tag ${id} tidak sesuai`);
    out.push({ id, value });
    i += 4 + len;
  }
  return out;
}

function tlv(id, value) {
  const len = Buffer.byteLength(value, 'utf8');
  if (len > 99) throw new Error(`Nilai tag ${id} terlalu panjang`);
  return id + String(len).padStart(2, '0') + value;
}

function validate(payload) {
  const p = String(payload).trim();
  if (!p.startsWith('000201')) throw new Error('Bukan payload QRIS (harus diawali 000201)');
  const crcIdx = p.lastIndexOf('6304');
  if (crcIdx === -1 || crcIdx !== p.length - 8) throw new Error('Tag CRC (63) tidak ditemukan di akhir payload');
  const expected = crc16ccitt(p.slice(0, crcIdx + 4));
  const actual = p.slice(crcIdx + 4).toUpperCase();
  if (expected !== actual) throw new Error(`CRC tidak cocok (tertulis ${actual}, seharusnya ${expected})`);
  return parseTLV(p.slice(0, crcIdx));
}

function info(payload) {
  const tags = validate(payload);
  const get = (id) => (tags.find((t) => t.id === id) || {}).value;
  return {
    isStatic: get('01') === '11',
    merchantName: get('59') || '',
    merchantCity: get('60') || '',
    currency: get('53') || '',
    amount: get('54') || null,
  };
}

/**
 * Ubah QRIS statis menjadi QRIS dinamis dengan nominal tetap.
 * - tag 01: "11" (statis) -> "12" (dinamis)
 * - tag 54: nominal (dihapus dulu kalau sudah ada)
 * - tag 55/56/57 (tip) dihapus supaya nominal tidak bisa ditambah pembayar
 * - tag 63: CRC dihitung ulang
 */
function toDynamic(staticPayload, amount) {
  if (!Number.isInteger(amount) || amount <= 0) throw new Error('Nominal harus bilangan bulat positif');
  const amountStr = String(amount);
  if (amountStr.length > 13) throw new Error('Nominal terlalu besar');

  const tags = validate(staticPayload).filter((t) => !['54', '55', '56', '57'].includes(t.id));
  const pi = tags.find((t) => t.id === '01');
  if (pi) pi.value = '12';
  else tags.splice(1, 0, { id: '01', value: '12' });

  // Sisipkan tag 54 sebelum tag pertama yang ID-nya > 54 (biasanya 58).
  let insertAt = tags.findIndex((t) => Number(t.id) > 54);
  if (insertAt === -1) insertAt = tags.length;
  tags.splice(insertAt, 0, { id: '54', value: amountStr });

  const body = tags.map((t) => tlv(t.id, t.value)).join('') + '6304';
  return body + crc16ccitt(body);
}

module.exports = { crc16ccitt, parseTLV, validate, info, toDynamic };
