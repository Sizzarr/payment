'use strict';
const express = require('express');
const { esc, rupiah, page } = require('../html');

module.exports = function payRoutes({ orders }) {
  const r = express.Router();

  r.get('/:id/status', (req, res) => {
    const o = orders.get(req.params.id);
    if (!o) return res.status(404).json({ error: 'not found' });
    res.json({ status: o.status, expires_at: o.expires_at, return_url: o.status === 'paid' ? o.return_url : null });
  });

  r.get('/:id', (req, res) => {
    const o = orders.get(req.params.id);
    if (!o) return res.status(404).send(page('Tidak ditemukan', '<main><div class="card">Order tidak ditemukan.</div></main>'));
    const pd = o.payment_data ? JSON.parse(o.payment_data) : {};
    const body = `
<main style="max-width:440px">
  <div class="card" style="text-align:center">
    <div class="muted">${esc(pd.merchant_name || '')}</div>
    <h1 style="margin-top:4px">${esc(o.description || 'Pembayaran')}</h1>
    <div id="pending" ${o.status !== 'pending' ? 'hidden' : ''}>
      <img src="${pd.qr_image || ''}" alt="QRIS" style="width:100%;max-width:320px;image-rendering:pixelated">
      <div class="muted">Total yang harus dibayar</div>
      <div style="font-size:30px;font-weight:700">${rupiah(o.total)}</div>
      <div class="muted">Termasuk kode unik ${rupiah(o.unique_code)}. Bayar <b>persis</b> sesuai nominal ini supaya otomatis terverifikasi.</div>
      <p>Berlaku <b id="cd">--:--</b></p>
      <div class="muted">Scan pakai aplikasi bank atau e-wallet apa pun yang mendukung QRIS.</div>
    </div>
    <div id="paid" ${o.status !== 'paid' ? 'hidden' : ''}><h2 style="color:#14692f">Pembayaran diterima ✓</h2><p>Terima kasih.</p></div>
    <div id="expired" ${!['expired', 'cancelled'].includes(o.status) ? 'hidden' : ''}>
      <h2>Order sudah tidak berlaku</h2>
      <p class="muted">Kalau kamu terlanjur membayar, hubungi penjual dengan ID order <code>${esc(o.id)}</code>.</p>
    </div>
  </div>
</main>
<script>
(function(){
  var id=${JSON.stringify(o.id)}, exp=${o.expires_at}, status=${JSON.stringify(o.status)};
  function show(s){['pending','paid','expired'].forEach(function(k){document.getElementById(k).hidden=(k!==(s==='cancelled'?'expired':s));});}
  function tick(){var s=Math.max(0,Math.floor((exp-Date.now())/1000));document.getElementById('cd').textContent=String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0');}
  async function poll(){
    try{var r=await fetch('/pay/'+id+'/status');var j=await r.json();
      if(j.status!==status){status=j.status;show(status);}
      if(status==='paid'&&j.return_url){setTimeout(function(){location.href=j.return_url;},2000);return;}
    }catch(e){}
    if(status==='pending'||status==='expired')setTimeout(poll,3000);
  }
  tick();setInterval(tick,1000);poll();
})();
</script>`;
    res.send(page('Bayar ' + rupiah(o.total), body));
  });

  return r;
};
