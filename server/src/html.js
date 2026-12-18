'use strict';

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const rupiah = (n) => 'Rp' + Number(n || 0).toLocaleString('id-ID');

const fmtTime = (t) =>
  t ? new Date(t).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', dateStyle: 'short', timeStyle: 'medium' }) : '';

const CSS = `
*{box-sizing:border-box}body{margin:0;font:15px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#f4f5f7;color:#1d2330}
a{color:#0b63c9}main{max-width:1100px;margin:0 auto;padding:20px}
.card{background:#fff;border-radius:12px;box-shadow:0 1px 3px rgba(0,0,0,.08);padding:20px;margin-bottom:16px}
h1{font-size:20px;margin:0 0 12px}h2{font-size:16px;margin:0 0 10px}
table{width:100%;border-collapse:collapse;font-size:13px}th,td{text-align:left;padding:7px 8px;border-bottom:1px solid #eceef2;vertical-align:top}
th{color:#5b6475;font-weight:600}.badge{display:inline-block;padding:1px 8px;border-radius:99px;font-size:12px;font-weight:600}
.pending{background:#fff4d6;color:#8a5a00}.paid,.matched,.delivered{background:#dcf5e3;color:#14692f}
.expired,.cancelled,.ignored{background:#eceef2;color:#5b6475}.unmatched,.ambiguous,.failed{background:#fde2e1;color:#a1231b}
button,.btn{font:inherit;font-size:13px;padding:5px 10px;border-radius:8px;border:1px solid #c9ced8;background:#fff;cursor:pointer}
button.primary{background:#0b63c9;border-color:#0b63c9;color:#fff}input,select{font:inherit;padding:6px 8px;border:1px solid #c9ced8;border-radius:8px}
.stats{display:flex;gap:12px;flex-wrap:wrap}.stat{flex:1;min-width:150px}.stat b{display:block;font-size:22px}
.muted{color:#6b7385;font-size:12px}nav a{margin-right:14px}form.inline{display:inline}
`;

const page = (title, body, { head = '' } = {}) => `<!DOCTYPE html>
<html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><style>${CSS}</style>${head}</head><body>${body}</body></html>`;

module.exports = { esc, rupiah, fmtTime, page };
