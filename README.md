# OTOKKROBUX PRO (starter backend)

Stack: Node.js + Express + SQLite + Xendit QR Codes API v2.

## Penting
- Ini starter project, bukan sistem yang sudah live. Tidak ada API key atau kredensial yang disertakan.
- Gunakan Xendit **Test Mode** dulu. Pastikan QR Code/QRIS aktif di dashboard Xendit.
- Xendit QRIS API: `POST https://api.xendit.co/qr_codes`, header `api-version: 2022-07-31`; callback token diverifikasi sebelum status pesanan diubah.
- QRIS/akun merchant harus memenuhi proses verifikasi dan ketentuan Xendit. Periksa juga apakah model bisnis dan produk yang dijual diizinkan penyedia pembayaran.
- Jangan pernah meminta password Roblox pelanggan.
- Pemenuhan Robux harus sesuai ketentuan Roblox. Website ini tidak mengotomatisasi distribusi Robux.

## Jalankan lokal
1. Install Node.js 20+.
2. Ekstrak ZIP lalu buka terminal di folder project.
3. Jalankan `npm install`.
4. Salin `.env.example` menjadi `.env`, lalu isi:
   - `JWT_SECRET` dengan secret acak yang panjang.
   - `XENDIT_SECRET_KEY` dengan API key TEST dari dashboard Xendit.
   - `XENDIT_CALLBACK_TOKEN` dengan callback verification token.
   - `ADMIN_EMAIL` dan `ADMIN_PASSWORD` (password admin minimal 12 karakter).
5. Jalankan `npm start`.
6. Buka `http://localhost:3000`.

Database SQLite `otokkrobux.sqlite` dibuat otomatis.

## Konfigurasi Xendit
1. Di Dashboard Xendit, pastikan QR Code/QRIS diaktifkan untuk akun merchant.
2. Untuk pengujian webhook lokal, gunakan tunnel HTTPS yang aman (contoh Cloudflare Tunnel/ngrok) menuju port 3000.
3. Atur callback QR Code Paid di dashboard ke:
   `https://DOMAIN-KAMU/api/webhooks/xendit`
4. Atur callback verification token sama persis dengan `XENDIT_CALLBACK_TOKEN`.
5. Pastikan endpoint dapat menerima POST dan mengembalikan HTTP 2xx.
6. Uji di Test Mode; baru pindah ke Live setelah akun disetujui dan pengujian selesai.

## API
- `GET /api/products`
- `POST /api/register` `{email,password}`
- `POST /api/login` `{email,password}`
- `POST /api/logout`
- `GET /api/me`
- `POST /api/orders` `{productId,robloxUsername}` (login wajib)
- `GET /api/orders`
- `POST /api/webhooks/xendit` (callback token wajib)
- `GET /api/admin/summary` (admin)
- `GET /api/admin/orders` (admin)
- `PATCH /api/admin/products/:id` (admin; body `{price,active}`)

## Sebelum produksi
- Gunakan HTTPS dan set `COOKIE_SECURE=true`.
- Tambahkan rate limiting, CSRF protection yang sesuai, audit log, backup DB, monitoring, dan kebijakan retensi data.
- Simpan database di storage persisten dan gunakan PostgreSQL/managed database jika deploy multi-instance.
- Validasi callback sesuai skema terbaru dari dashboard/dokumentasi Xendit, dan lakukan rekonsiliasi status melalui API status jika callback tertunda.
- Tambahkan proses admin untuk refund, dispute, fulfillment, dan support; jangan mengubah status pembayaran secara manual tanpa bukti.
- Minta review keamanan sebelum menerima transaksi sungguhan.

Admin dibuat dari variabel `ADMIN_EMAIL` dan `ADMIN_PASSWORD` saat server pertama dijalankan. Jangan gunakan kredensial contoh.


## Deployment on Render (recommended starter)
1. Push this folder to a **private GitHub repository**. Do not commit `.env`, API keys, database files, or passwords.
2. In Render, choose **New > Web Service**, connect the repository.
3. Runtime: Node. Build command: `npm install`. Start command: `npm start`.
4. For a first smoke test only, you may deploy with `DB_PATH=otokkrobux.sqlite`, but never accept real orders on an ephemeral filesystem.
5. For the SQLite design in this starter, select a **paid** web service and attach a persistent disk with mount path `/var/data`. Set environment variable `DB_PATH=/var/data/otokkrobux.sqlite`.
6. Set all variables from `.env.example` in Render's Environment page. Set `NODE_ENV=production`, `COOKIE_SECURE=true`, and `BASE_URL=https://thisotokkrobux.com`.
7. Set a health check path to `/api/health`, then deploy.
8. Add `thisotokkrobux.com` in the service's Settings > Custom Domains. Render will show the exact DNS records for your service. Add those records at the company where you bought the domain. Remove conflicting `AAAA` records if Render's DNS guide instructs you to; do not guess DNS targets.
9. Wait for domain verification and managed TLS certificate. Confirm `https://thisotokkrobux.com/api/health` returns JSON.
10. In Xendit **Test Mode**, enable QR Code/QRIS, create a Test Secret API Key with the required money-in write permission, and set the callback verification token. In Render, set `XENDIT_SECRET_KEY` and `XENDIT_CALLBACK_TOKEN` to the TEST credentials.
11. Set the Xendit QR Code Paid callback URL to `https://thisotokkrobux.com/api/webhooks/xendit`, then use Test & Save and confirm a 2xx response. Use the correct QR Code callback setting for the QR Codes API product.
12. Run a complete test payment and verify that the order changes to PAID only after a verified server callback. Check server logs and Xendit webhook delivery logs.
13. Only after Xendit approves your business and enables QRIS in Live Mode, replace the TEST key/token with LIVE credentials and repeat callback verification.

### Production warning
This SQLite starter uses one server instance and a persistent disk. Render persistent disks are single-instance and have deployment/availability trade-offs. For a larger store, migrate to managed PostgreSQL, add rate limiting and CSRF protection, event idempotency, reconciliation via Xendit API, backups, audit logs, monitoring, and order fulfillment review. Do not manually mark an order paid based on a screenshot or browser action.
