# QRIS Gateway Pribadi

Payment gateway sederhana untuk dipakai sendiri, memakai QRIS statis milikmu (DANA Bisnis atau QRIS bank). Tidak ada potongan per transaksi dari pihak ketiga. Yang tetap berlaku hanya MDR QRIS dari penyedia QRIS-mu sendiri (cek di aplikasi DANA Bisnis / bank).

```
Aplikasi kamu ──POST /api/orders──▶ Server gateway ──▶ halaman checkout (QRIS dinamis, nominal unik)
                                          ▲                         │ pembeli scan & bayar
                                          │                         ▼
                 webhook "order.paid" ◀───┤            DANA Bisnis / bank di HP kamu
                                          │                         │ notifikasi "uang masuk"
                                          └── POST bertanda tangan ◀─┘  (aplikasi QRIS Notifier)
```

Cara kerjanya:
1. Aplikasimu membuat order, misalnya Rp25.000. Server menambahkan kode unik 1–999, jadi totalnya misalnya Rp25.212, lalu mengubah QRIS statismu menjadi QRIS dinamis dengan nominal Rp25.212 (tag 01 → `12`, sisip tag 54, hitung ulang CRC16).
2. Pembeli scan dan bayar. Nominal sudah terisi otomatis di aplikasi pembeli.
3. HP kamu menerima notifikasi "uang masuk Rp25.212". Aplikasi Android **QRIS Notifier** meneruskannya ke server dengan tanda tangan HMAC.
4. Server mencocokkan Rp25.212 dengan order pending, menandainya lunas, lalu mengirim webhook ke aplikasimu.

Isi folder:
- `server/` Node.js 22+ (Express + SQLite): API, checkout, dashboard, webhook.
- `android/` Kotlin: aplikasi pembaca notifikasi (NotificationListenerService).

---

## 1. Menyiapkan server

Butuh Node.js 22 atau lebih baru.

```bash
cd server
npm install
cp .env.example .env
node scripts/gen-secrets.js     # salin hasilnya ke .env
```

**Ambil payload QRIS statis kamu.** Scan gambar QRIS DANA Bisnis / bank pakai aplikasi pembaca QR biasa (bukan aplikasi pembayaran), lalu salin teksnya (diawali `000201...`, diakhiri `6304XXXX`). Isi ke `QRIS_STATIC` di `.env`. Cek dulu:

```bash
node scripts/check-qris.js "000201010211..." 10123
```

Kalau muncul nama merchant kamu dan payload dinamis, coba scan hasilnya (buat jadi QR, misalnya lewat dashboard → "Buat order tes") dengan aplikasi bank lain. Nominal harus langsung terisi dan nama merchant harus nama kamu. **Lakukan uji bayar sungguhan dengan nominal kecil sebelum dipakai.**

Jalankan:

```bash
npm start          # server di http://localhost:3000
npm test           # 16 tes otomatis
```

Dashboard: `http://localhost:3000/admin` (login `ADMIN_USER` / `ADMIN_PASS`).

**Online-kan server.** HP harus bisa menghubungi server, dan pembeli harus bisa membuka halaman checkout. Taruh di VPS dengan HTTPS, misalnya pakai Caddy:

```
pay.domainkamu.com {
    reverse_proxy localhost:3000
}
```

Lalu set `BASE_URL=https://pay.domainkamu.com`. Jalankan dengan `pm2` atau systemd supaya hidup terus. Database ada di `server/data/gateway.db` (backup berkala).

### Isi `.env`

| Variabel | Fungsi |
|---|---|
| `QRIS_STATIC` | Payload QRIS statis kamu |
| `API_KEY` | Kunci untuk aplikasimu memanggil API |
| `DEVICE_SECRET` | Rahasia bersama dengan aplikasi Android (HMAC) |
| `WEBHOOK_URL`, `WEBHOOK_SECRET` | Tujuan & kunci tanda tangan webhook |
| `ORDER_TTL_MINUTES` | Masa berlaku order (default 15) |
| `LATE_GRACE_MINUTES` | Pembayaran telat sampai sekian menit setelah kedaluwarsa tetap dicocokkan (default 10) |
| `UNIQUE_MIN`, `UNIQUE_MAX` | Rentang kode unik (default 1–999) |

---

## 2. API untuk aplikasimu

Semua request pakai header `Authorization: Bearer <API_KEY>`.

**Buat order**

```bash
curl -X POST https://pay.domainkamu.com/api/orders \
  -H "Authorization: Bearer $API_KEY" -H "Content-Type: application/json" \
  -d '{"amount":25000,"reference":"INV-001","description":"Paket Premium",
       "callback_url":"https://appkamu.com/webhook/qris","return_url":"https://appkamu.com/terima-kasih"}'
```

Hanya `amount` yang wajib. `callback_url` menggantikan `WEBHOOK_URL` untuk order ini. `return_url` adalah halaman tujuan pembeli setelah lunas. `expires_in_minutes` opsional.

Respon (dipersingkat):

```json
{
  "id": "ord_WxaOCM_TaCyw", "reference": "INV-001", "method": "qris",
  "amount": 25000, "unique_code": 212, "total": 25212, "status": "pending",
  "expires_at": "2026-12-17T04:20:16.553Z",
  "checkout_url": "https://pay.domainkamu.com/pay/ord_WxaOCM_TaCyw",
  "payment": { "qris_payload": "000201010212...", "qr_image": "data:image/png;base64,...", "merchant_name": "TOKO KAMU" }
}
```

Arahkan pembeli ke `checkout_url`, atau tampilkan `qr_image` dan `total` di aplikasimu sendiri.

- `GET /api/orders/:id` → status terbaru (`pending`, `paid`, `expired`, `cancelled`)
- `POST /api/orders/:id/cancel` → batalkan order pending

**Webhook.** Dikirim saat order `order.paid` dan `order.expired`:

```
POST <callback_url atau WEBHOOK_URL>
X-Gateway-Event: order.paid
X-Gateway-Timestamp: 1765944316
X-Gateway-Signature: sha256=<hex HMAC_SHA256(WEBHOOK_SECRET, timestamp + "." + body)>

{"event":"order.paid","data":{ ...order... }}
```

Contoh verifikasi (Node.js / Express):

```js
const crypto = require('crypto');
app.post('/webhook/qris', express.raw({ type: 'application/json' }), (req, res) => {
  const ts = req.get('X-Gateway-Timestamp');
  const expected = 'sha256=' + crypto.createHmac('sha256', process.env.WEBHOOK_SECRET)
    .update(`${ts}.${req.body}`).digest('hex');
  const given = req.get('X-Gateway-Signature') || '';
  if (given.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected)))
    return res.status(401).end();
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return res.status(401).end();
  const { event, data } = JSON.parse(req.body);
  if (event === 'order.paid') { /* tandai invoice data.reference lunas (idempotent!) */ }
  res.send('ok');
});
```

Balas HTTP 2xx. Kalau gagal, server mengulang otomatis (10 dtk, 30 dtk, 2 mnt, 10 mnt, ... sampai sekitar 6 jam). Bisa juga dikirim ulang dari dashboard → Webhook. Buat handler-mu idempotent karena webhook yang sama bisa datang lebih dari sekali.

---

## 3. Aplikasi Android (QRIS Notifier)

Pasang di HP yang menerima notifikasi DANA Bisnis / mobile banking kamu.

1. Buka folder `android/` di Android Studio, tunggu Gradle sync, lalu **Run** ke HP (atau Build → Build APK).
2. Di aplikasi, tekan **Izinkan akses notifikasi** dan aktifkan QRIS Notifier.
3. Tekan **Matikan optimasi baterai**. Di HP Xiaomi/Oppo/Vivo/Realme, aktifkan juga "Autostart" dan kunci aplikasi di daftar recent apps, kalau tidak Android bisa mematikannya.
4. Isi URL server dan `DEVICE_SECRET`, lalu tekan **Tes koneksi**. Harus muncul "Koneksi OK".
5. **Cari nama paket yang benar.** Nyalakan *Mode deteksi*, minta seseorang membayar ke QRIS kamu (atau transfer kecil), lalu lihat log. Akan muncul baris seperti `[deteksi] id.dana | Pembayaran Diterima | ...`. Masukkan nama paket itu di kolom "Nama paket" dan simpan. Matikan lagi mode deteksi. (Default `id.dana, id.dana.business` hanya perkiraan.)
6. **Sesuaikan `server/parsers.json`** dengan teks notifikasi asli yang terlihat di dashboard → Notifikasi: nama paket, kata kunci uang masuk (`mustMatch`), kata kunci uang keluar (`mustNotMatch`), dan regex nominal. Tekan "Muat ulang parsers.json" di dashboard, tidak perlu restart.

HP hanya mengirim notifikasi dari aplikasi yang ada di daftar paket. Notifikasi lain (WhatsApp, dll.) tidak pernah keluar dari HP. Kalau HP sedang offline, pengiriman diulang otomatis saat online lagi.

**Uji tanpa HP:**

```bash
node scripts/simulate-notification.js 25212
```

---

## 4. Menambah metode lain nanti (misalnya crypto)

Metode pembayaran ada di `server/src/methods/`. Metode baru cukup mengekspor `{ name, label, usesUniqueCode, createPayment(order) }`, didaftarkan di `methods/index.js`, dan konfirmasinya memanggil `orders.markPaid(id, { via: '...' })` dari route-nya sendiri. Aplikasimu cukup mengirim `"method": "nama"` saat membuat order. Order, webhook, checkout, dan dashboard tidak perlu diubah.

---

## 5. Keterbatasan dan risiko (penting dibaca)

- **Tidak resmi.** Ini bukan integrasi API resmi dari DANA, bank, atau Bank Indonesia. Konfirmasi bergantung pada notifikasi di HP. Ubah QRIS statis jadi dinamis adalah teknik yang umum dipakai, tapi kebijakan penyedia QRIS-mu bisa berubah. Pakai untuk transaksi pribadi / skala kecil.
- **Bergantung format notifikasi.** Kalau DANA atau bank mengubah teks notifikasinya, atau notifikasi dimatikan, order tidak otomatis lunas. Pantau dashboard → Notifikasi; status `ignored` / `unmatched` yang tidak biasa berarti `parsers.json` perlu disesuaikan.
- **HP harus hidup dan online.** Kalau HP mati, baterai habis, atau Android mematikan aplikasi, pembayaran tetap masuk ke rekeningmu tapi order baru lunas setelah HP kembali online (atau kamu tandai manual).
- **Nominal sama.** Server menjamin tidak ada dua order aktif dengan total yang sama (termasuk order yang baru kedaluwarsa dalam masa tenggang). Tapi kalau ada orang lain membayar ke QRIS-mu dengan nominal kebetulan sama persis dengan order pending, order itu bisa ikut tertandai lunas. Risiko ini kecil tapi ada. Kalau sangat sering transaksi bernominal sama, slot kode unik bisa habis (API membalas 503).
- **Pembeli salah nominal.** Kalau pembeli mengetik nominal sendiri (misalnya pakai QR statis lama), uangnya masuk tapi tidak cocok. Muncul sebagai `unmatched` di dashboard dan bisa dicocokkan manual.
- **Notifikasi bisa dipalsukan oleh siapa pun yang tahu `DEVICE_SECRET`.** Jaga secret itu, pakai HTTPS, dan untuk nominal besar cek mutasi di aplikasi DANA/bank sebelum mengirim barang.
- Kode unik membuat pembeli membayar sedikit lebih besar (maksimal Rp999 dengan setelan default). Kalau mau, kurangi `UNIQUE_MAX` atau ubah logika jadi diskon (kurangi, bukan tambah).
- Aplikasi Android belum saya build di lingkungan saya (tidak ada Android SDK). Kodenya sudah saya kompilasi terhadap API Android, tapi build pertama di Android Studio mungkin minta update versi plugin. Ikuti saja saran Android Studio.
