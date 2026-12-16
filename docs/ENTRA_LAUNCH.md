# Launch login Microsoft Entra

Panduan ini menjelaskan login identitas dasar. Pilot Outlook langsung menambahkan
izin mail hanya saat flag Graph dinyalakan; lihat [panduan Graph](OUTLOOK_GRAPH.md).
Pembatasan PIC dan pemeriksaan token tetap berlaku. Mengaktifkan Graph tidak
mengaktifkan pengirim atau mengubah antrean Power Automate yang lama.

Status 14 Desember 2026: implementasi login disiapkan terpisah dari integrasi
data PIC. Target uji pengguna adalah akun Helmi. Login tidak mengaktifkan
pembacaan/kirim email atau akses database perusahaan.

Pembaruan 15 Desember 2026: kode sudah terpasang pada deployment Cloudflare
yang tercatat di `cloudflare/DEPLOYMENT.md`. Pemeriksaan live mengonfirmasi
`configured:false` dan `dataConnected:false`. Login Microsoft dan uji akun
pilot belum dilakukan; konfigurasi Entra masih perlu diselesaikan.

## Staging untuk uji Helmi

Staging aktif mulai 15 Desember 2026. Gunakan lingkungan ini untuk pengaturan
dan uji login pertama, dengan data contoh. Konfigurasi dan secret milik staging
dipasang pada Worker `creator-outreach-hub-staging` secara terpisah.

| Lingkungan | Website | Alamat balik login (Web redirect URI) |
| --- | --- | --- |
| Staging — uji Helmi | https://creator-outreach-hub-staging.yuxijayatama-operational.workers.dev | https://creator-outreach-hub-staging.yuxijayatama-operational.workers.dev/api/auth/callback |
| Website utama | https://personalizedemailreachout.yuxijayatama-operational.workers.dev | https://personalizedemailreachout.yuxijayatama-operational.workers.dev/api/auth/callback |

Untuk staging, nilai `APP_ORIGIN` saat aktivasi adalah
`https://creator-outreach-hub-staging.yuxijayatama-operational.workers.dev`.
Pasang seluruh konfigurasi Entra bersamaan sesuai bagian konfigurasi di bawah.
Gunakan cookie key berbeda untuk masing-masing lingkungan. Pengaturan Entra
dan uji login Microsoft masih menunggu tim IT; halaman staging yang terbuka
belum berarti login atau pemisahan data PIC sudah lolos pengujian.

## Pengaturan aplikasi Microsoft

Periksa App Registration USEE yang sudah disetujui sebelum memutuskan memakai
aplikasi yang sama atau mendaftarkan aplikasi outreach tersendiri. Jangan
mengubah secret, izin Graph atau alamat balik aplikasi USEE yang sedang berjalan.
Pemeriksaan portal pada sesi ini meminta verifikasi Microsoft Authenticator;
daftar aplikasi dan redirect URI aktual belum berhasil diperiksa.

- Account type: tenant perusahaan saja (single tenant).
- Platform redirect: **Web**, bukan SPA atau mobile.
- Redirect URI tepat: gunakan alamat balik sesuai lingkungan pada tabel di atas.
  Mulai dengan staging untuk uji Helmi.
- Flow: authorization code dengan PKCE, state dan nonce.
- Scope: `openid profile email`. Tidak meminta `Mail.Read`, `Mail.Send`,
  `User.Read`, atau `offline_access`.
- Pengguna uji: Helmi. Izin/assignment pengguna pada aplikasi Microsoft harus
  mengikuti pengaturan perusahaan yang sudah disetujui.

## Konfigurasi deployment

Isi kelima binding secara bersamaan pada deployment yang dituju:

| Nama | Jenis |
| --- | --- |
| `APP_ORIGIN` | Origin HTTPS website, tanpa path |
| `ENTRA_TENANT_ID` | Directory/tenant ID perusahaan |
| `ENTRA_CLIENT_ID` | Application/client ID yang redirect-nya sudah didaftarkan |
| `ENTRA_CLIENT_SECRET` | Secret aplikasi yang dipasang melalui pengelolaan secret, bukan chat/Git/frontend |
| `AUTH_COOKIE_KEY` | 64 byte acak kriptografis dalam 128 karakter hex; secret terpisah dari Microsoft |

Seluruh nilai kosong mempertahankan mode demo/legacy yang sudah ada.
Konfigurasi sebagian atau tidak valid ditolak saat startup. Jangan memasang
secret aplikasi USEE lama ke layanan baru tanpa otorisasi yang sesuai; buat
credential terpisah jika dipilih aplikasi baru atau kebijakan perusahaan
memerlukannya. Jangan meminta service-role key atau akses admin database.

Perubahan binding memerlukan restart/rollout container agar konfigurasi baru
terbaca. Jangan menganggap deployment Worker saja pasti memperbarui environment
container yang sedang berjalan.

## Perilaku dan batas

- `/api/auth/config` mengembalikan kesiapan login dan `dataConnected:false`.
- `/api/auth/microsoft` memulai login di tenant tetap.
- `/api/auth/callback` memvalidasi transaksi dan token melalui pustaka OIDC.
  Signature, issuer, audience, expiration, nonce, tenant dan object ID diperiksa.
- Identitas stabil: `ms:<tenant-id>:<object-id>`, sesuai format identitas USEE.
  Nama/email hanya untuk tampilan, bukan izin data PIC.
- Sesi dienkripsi dalam cookie `__Host-`, Secure, HttpOnly, SameSite=Lax.
  Umur sesi maksimal satu jam atau masa berlaku ID token, mana yang lebih dulu.
  Token Microsoft tidak disimpan atau dikirim ke frontend.
- `/api/auth/me` hanya memberi identitas sesi. Login berhasil menampilkan akun
  dan keterangan bahwa data PIC belum tersambung; tidak menampilkan data demo
  sebagai data pribadi pengguna.
- Logout memerlukan POST, origin yang benar dan token CSRF. Logout keluar dari
  aplikasi ini, bukan seluruh aplikasi Microsoft di browser.
- Ketika Entra aktif, gateway Supabase lama ditolak. Integrasi PIC yang terpisah
  harus diperiksa sebelum data perusahaan dibuka.

## Uji penerimaan Helmi

Untuk menampilkan ringkasan email setelah login, ikuti
[panduan koneksi baca USEE](USEE_EMAIL_READER.md). Kunci reader dipasang khusus
pada staging. Login sendiri tidak memberikan hak membaca data sumber.

1. Buka website pada browser dengan penyimpanan bersih: halaman login muncul.
2. Pilih akun Helmi dan selesaikan login/Authenticator di Microsoft.
3. Aplikasi menampilkan identitas Helmi yang benar, tanpa isi email/PIC lain.
4. Muat ulang dan pastikan sesi dipulihkan; ulangi setelah container restart.
5. Keluar, lalu tombol Back/muat ulang tidak memulihkan sesi aplikasi.
6. Uji akun lain/luar tenant, pembatalan login, waktu login habis dan kegagalan
   Microsoft. Tampilkan pesan yang jelas tanpa membocorkan kode/token.
7. Uji isolasi kreator, inbox, lampiran, dashboard dan pengiriman dengan dua PIC
   dilakukan setelah integrasi data tersedia, bukan dianggap lulus pada tahap ini.

Uji otomatis memakai identitas sintetis dan signing key fixture khusus uji.
Hasil CI dan deployment aktual dicatat terpisah setelah dijalankan.

Referensi:
- https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow
- https://learn.microsoft.com/en-us/entra/identity-platform/how-to-add-redirect-uri
- https://docs.rs/openidconnect/4.1.0/openidconnect/
