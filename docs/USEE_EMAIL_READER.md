# Sambungan baca email dan penugasan USEE

**Panduan aktif untuk Supabase: [jalur Data API](USEE_READER_API.md).** Role reader
tetap NOLOGIN. Catatan koneksi PostgreSQL langsung di bawah adalah rancangan
awal; langkah aktivasi LOGIN-nya tidak digunakan untuk Supabase dengan pg_net.

Tujuan: setelah login Microsoft, pengguna membaca ringkasan email dari kotak
yang ditugaskan kepadanya. Inbox dan detail percakapan tetap menjadi alur baca.
Sinkronisasi, status baca Outlook, penugasan, draft, pengiriman dan antrean sumber
tidak diubah oleh pembaca ini. Pengiriman tetap mengikuti sistem yang terpisah.

## Status dan sumber

Kode koneksi disiapkan untuk staging. Akses nyata membutuhkan login Entra dan
credential database reader khusus yang dipasang IT. Koneksi MCP di chat bukan
credential aplikasi dan tidak dipindahkan ke server website.

Kode sudah terpasang di staging pada 15 Desember 2026 dan tergabung melalui
[PR #2](https://github.com/YuxiJayatamaID/creator-outreach-hub/pull/2).
[Pemeriksaan kode dan fixture PostgreSQL](https://github.com/YuxiJayatamaID/creator-outreach-hub/actions/runs/49490517197)
lulus.

Pemeriksaan sesudah pengaturan IT pada 15 Desember 2026:

- Staging: `entraConfigured:true` dan `companyReaderConfigured:false`.
- Daftar nama secret staging memuat lima pengaturan Entra, tetapi belum memuat
  `USEE_DATABASE_URL`. Nilai secret tidak dibaca atau ditampilkan.
- Metadata USEE Database menunjukkan role `creator_outreach_reader` belum ada;
  grant kolom dan policy reader tersebut juga belum ada.
- Login Microsoft sudah aktif. Pembacaan data PIC masih menunggu pemasangan
  akun reader dan koneksi database, lalu uji akses dengan akun pilot.

IT perlu melanjutkan bagian **Pekerjaan IT yang diperlukan** di bawah: siapkan
akun baca terbatas, pasang secret `USEE_DATABASE_URL`, pastikan `USEE_PROJECT_REF`
sesuai project perusahaan, lalu restart/rollout container staging. Pengaturan
Entra yang sudah berhasil tidak perlu diulang untuk langkah koneksi database ini.

Sumber yang diperlukan hanya:

| Sumber | Kolom yang dibaca | Tujuan |
| --- | --- | --- |
| `usee_workspace.members` | `id`, `identity`, `status` | Menghubungkan identitas Microsoft ke anggota aktif |
| `usee_workspace.ew_mailboxes` | `mailbox`, `pic`, `owner`, `status`, `mode` | Penugasan langsung yang berstatus verified |
| `usee_workspace.ew_messages` | `mailbox`, `message_id`, `conversation`, `direction`, `at`, `sender`, `recipients`, `subject`, `preview`, `web_link` | Membaca ringkasan pesan dan percakapan |

Tabel pesan menyimpan ringkasan, bukan jaminan isi lengkap/lampiran. UI memberi
tautan Outlook yang telah dibatasi ke host Microsoft Outlook. Teks pesan tidak
dirender sebagai HTML, dikirim ke AI, atau disimpan ke browser storage.

## Aturan akses

- Identitas berasal dari cookie sesi Entra yang diverifikasi, dengan format
  `ms:<tenant-id>:<object-id>`. Nama/email dari browser tidak memberi akses.
- Setiap permintaan memeriksa anggota aktif dan `ew_mailboxes.owner=members.id`
  dengan status mailbox verified. Alias dari pemetaan nama lama tidak otomatis
  memperluas akses. Administrator aplikasi juga tidak otomatis mendapat semua PIC.
- Mailbox dan conversation/message ID selalu diperiksa bersama. ID percakapan
  yang sama pada mailbox berbeda tidak menggabungkan data antar pemilik.
- Semua query berparameter di dalam transaksi READ ONLY, diselesaikan dengan
  rollback. Identitas RLS berlaku hanya untuk transaksi itu (`SET LOCAL` melalui
  `set_config(..., true)`). Tidak ada cache penugasan pada server.
- Maksimal dua permintaan database bersamaan, batas koneksi lima detik, query
  tiga detik, lock satu detik. Daftar maksimal 100 pesan per halaman, percakapan
  100 pesan terbaru; kegagalan tidak diganti dengan data demo atau angka nol.
  Offset daftar dibatasi sampai 5000; gunakan pencarian yang lebih spesifik
  atau Outlook untuk riwayat di luar batas tersebut.
- RLS untuk reader membatasi anggota, mailbox dan pesan secara terpisah dari
  filter backend. Perubahan status/penugasan berlaku pada permintaan berikutnya.
- TLS wajib dengan pemeriksaan sertifikat/hostname. Role owner, service-role,
  host lain, hostaddr dan override options ditolak oleh konfigurasi koneksi.

## Pekerjaan IT yang diperlukan

1. Review [usulan akses reader](sql/usee-reader-access.sql). File tersebut **tidak
   dijalankan oleh agent pada produksi**. Pemasangannya mengikuti proses akses
   perusahaan oleh pihak yang sudah berwenang. Uji dahulu pada database terisolasi.
   Role baru hanya memerlukan kolom di tiga sumber di atas; jangan memberi akses
   administrator atau menyalin role aplikasi perusahaan yang dapat menulis.
2. Pastikan role reader tidak memiliki hak tambahan dari role membership atau
   grant PUBLIC yang tidak diperlukan. Buat credential login tersendiri melalui
   pengelolaan rahasia perusahaan. SQL usulan tidak memuat password dan awalnya
   membuat role NOLOGIN; IT mengaktifkan credential setelah review.
3. Pasang `USEE_DATABASE_URL` sebagai **secret staging**, dan `USEE_PROJECT_REF`
   untuk project perusahaan. URL harus memakai `creator_outreach_reader` pada
   host database Supabase atau `creator_outreach_reader.<project-ref>` pada pooler,
   database `postgres`. Jangan kirim URL berpassword melalui chat/GitHub/frontend.
4. Lengkapi lima pengaturan Entra pada [panduan login](ENTRA_LAUNCH.md), lalu
   restart/rollout container staging. Jangan menyalin cookie key lingkungan utama.
5. Uji login pilot, daftar penugasan, daftar pesan, pencarian dan percakapan.
   Uji minimal dua PIC untuk akses ID palsu, penugasan berpindah, status anggota
   nonaktif, logout/pergantian akun dan kegagalan sumber. Verifikasi pembacaan
   tidak mengubah antrean atau status source. Belum mengirim email pengujian.

## Endpoint

- `GET /api/company/mailboxes`: daftar kotak email yang ditugaskan langsung.
- `GET /api/company/messages?mailbox=...&search=...&offset=0&limit=50`.
- `GET /api/company/conversation?mailbox=...&conversation=...`.
- Untuk pesan tanpa conversation, gunakan `message_id=...` sebagai gantinya.

Semua endpoint membutuhkan sesi Entra; tidak ada endpoint SQL bebas, penulisan,
pengiriman atau override PIC. `companyReaderConfigured` hanya berarti konfigurasi
tersedia. `dataConnected:true` baru dikembalikan oleh pembacaan yang sukses dengan
anggota aktif; penanda konfigurasi saja bukan bukti koneksi berhasil.
