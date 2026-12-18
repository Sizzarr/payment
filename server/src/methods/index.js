'use strict';
// Registry metode pembayaran. Untuk menambah metode baru (mis. crypto nanti),
// buat file di folder ini yang mengekspor { name, label, usesUniqueCode, createPayment(order) }
// lalu daftarkan di bawah. Konfirmasi pembayarannya bisa lewat route sendiri
// yang memanggil orders.markPaid().
module.exports = function loadMethods(config) {
  const methods = {};
  const qris = require('./qris')(config);
  methods[qris.name] = qris;
  return methods;
};
