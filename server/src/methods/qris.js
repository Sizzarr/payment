'use strict';
const QRCode = require('qrcode');
const qris = require('../qris');

// Metode pembayaran QRIS: nominal unik + QRIS dinamis, dikonfirmasi lewat notifikasi HP.
module.exports = function qrisMethod(config) {
  const merchant = qris.info(config.qrisStatic);
  if (!merchant.isStatic) {
    console.warn('[qris] Peringatan: QRIS_STATIC bukan QRIS statis (tag 01 bukan 11). Tetap dipakai.');
  }
  return {
    name: 'qris',
    label: 'QRIS',
    usesUniqueCode: true,
    merchant,
    async createPayment(order) {
      const payload = qris.toDynamic(config.qrisStatic, order.total);
      const qrImage = await QRCode.toDataURL(payload, { errorCorrectionLevel: 'M', margin: 2, width: 360 });
      return { qris_payload: payload, qr_image: qrImage, merchant_name: merchant.merchantName };
    },
  };
};
