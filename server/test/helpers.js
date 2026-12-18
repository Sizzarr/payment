'use strict';
const qris = require('../src/qris');

const tlv = (id, v) => id + String(v.length).padStart(2, '0') + v;

// QRIS statis buatan untuk pengujian (bukan milik merchant asli).
function sampleStatic({ withTip = false } = {}) {
  const body =
    tlv('00', '01') + tlv('01', '11') +
    tlv('26', tlv('00', 'ID.CO.CONTOH.WWW') + tlv('01', '936009990000000001') + tlv('02', 'ID1234567890123') + tlv('03', 'UMI')) +
    tlv('51', tlv('00', 'ID.CO.QRIS.WWW') + tlv('02', 'ID1020000000001') + tlv('03', 'UMI')) +
    tlv('52', '5499') + tlv('53', '360') + (withTip ? tlv('55', '02') + tlv('57', '5') : '') +
    tlv('58', 'ID') + tlv('59', 'TOKO CONTOH') + tlv('60', 'JAKARTA') + tlv('61', '12345') +
    tlv('62', tlv('07', 'A01')) + '6304';
  return body + qris.crc16ccitt(body);
}

module.exports = { sampleStatic, tlv };
