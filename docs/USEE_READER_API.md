# Sambungan baca USEE melalui Data API

Gunakan jalur ini pada Supabase yang memakai pg_net. Role
`creator_outreach_reader` tetap **NOLOGIN**: aplikasi memakai loket baca HTTP,
tanpa credential untuk masuk langsung ke PostgreSQL. Frontend dan alur Inbox
tetap memakai endpoint company yang sama pada backend Rust.

Supabase tidak mendukung pencabutan grant pg_net per project. Jangan mengubah
PUBLIC, menonaktifkan pg_net, atau membuka schema `net` untuk menyiapkan reader.
Lihat [batas platform dan anjuran Data API](https://supabase.com/kb/troubleshooting/revoking-access-to-pg_net-objects-has-no-effect-0bbc16).

## Bentuk akses

- Definisi grant sumber tetap pada [usee-reader-access.sql](sql/usee-reader-access.sql):
  SELECT kolom yang diperlukan dari anggota, penugasan mailbox dan pesan.
- [Installer API](sql/usee-reader-api.sql) menambahkan schema private dan dua
  fungsi khusus. Tidak mengubah isi sumber, policy lama, assignment atau antrean.
- Gateway public memakai SECURITY INVOKER. Helper private dimiliki role reader
  NOLOGIN, tidak memiliki BYPASSRLS dan tidak memiliki tabel sumber. RLS tetap
  membatasi identitas Microsoft aktif dan assignment verified yang sesuai.
- Helper memakai SECURITY DEFINER hanya untuk berpindah ke role reader yang
  sempit. Search path terkunci; query SELECT tetap, tanpa SQL dinamis atau opsi
  tulis. Schema private tidak ditambahkan ke daftar exposed schemas.
- Kedua fungsi STABLE. PostgREST menjalankan panggilan STABLE dalam transaksi
  READ ONLY, termasuk POST. Role pemilik juga tidak mempunyai DML sumber.
- Anon tidak mendapat SELECT pada sumber. Token server khusus diperiksa sebelum
  sumber dibaca. Hanya hash SHA-256 token acak yang disimpan pada definisi helper.
- Identitas tetap berasal dari cookie Entra terverifikasi di Rust. Nama, email
  display, header identitas dari browser atau pilihan PIC bukan sumber izin.
- Daftar, pencarian, pagination, percakapan, batas ukuran dan sanitasi link
  Outlook dipertahankan. Data sumber tidak diganti dengan demo saat terjadi error.

## Pemasangan

1. Verifikasi role sumber tetap NOLOGIN, tanpa superuser/BYPASSRLS, ownership
   sumber atau hak tulis. RLS sumber harus sudah aktif. Jangan membuat ulang
   policy/grant yang sudah terpasang tanpa memeriksa keadaan aktual.
2. Buat token server baru dari 48 byte acak kriptografis, encode base64url tanpa
   padding sehingga panjangnya 64 karakter. Token ini hanya untuk reader API;
   jangan gunakan password database, secret/service-role key atau token Microsoft.
3. Simpan token di pengelolaan secret. Hitung SHA-256 dan ganti seluruh placeholder
   `__OUTREACH_READER_KEY_SHA256__` pada installer dengan 64 karakter hex hash.
   SQL boleh berisi hash saja. Token asli tidak boleh ada di chat/Git/frontend.
4. Review installer lalu jalankan melalui SQL Editor pada project yang benar.
   Installer meminjam kemampuan SET untuk role reader yang sudah dikelola
   pemasang, membuat helper dengan owner reader, lalu mengembalikan seluruh
   membership pemasang persis seperti semula sebelum commit. Tidak mengambil
   role internal Supabase. Semua perubahan berada dalam satu transaksi.
5. Hasil akhir harus menampilkan `reader_api_installed`,
   `reader_remains_nologin=true`, dan `api_read_only=true`.
6. Pasang konfigurasi server berikut secara bersamaan pada **staging**. Pertahankan
   pengaturan Entra yang sudah aktif. Jangan pasang USEE_DATABASE_URL bersamaan.

| Pengaturan | Isi |
| --- | --- |
| USEE_READER_API_URL | Origin HTTPS project Supabase, tanpa path |
| USEE_READER_PUBLIC_KEY | Publishable key aktif, awalan sb_publishable_ |
| USEE_READER_API_TOKEN | Token reader acak 64 karakter dari langkah 2 |
| USEE_PROJECT_REF | Project reference yang disetujui |

Konfigurasi disediakan ke container oleh adapter Worker; perubahan memerlukan
restart/rollout container. Tidak ada nilai reader yang diberi awalan VITE_.
Jalur PostgreSQL langsung tetap tersedia untuk pengujian terisolasi/lingkungan
lain yang hak efektifnya sudah disetujui; jangan mengaktifkan LOGIN pada role
reader Supabase untuk melewati jalur API ini.

## Pemeriksaan

Uji token salah/tanpa token, anggota nonaktif, mailbox asing, ID percakapan lintas
mailbox, pencarian, pagination dan pergantian assignment. Verifikasi role tetap
NOLOGIN, membership pemasang dipulihkan dan data/antrean tidak berubah. Lanjutkan
dengan login Microsoft asli akun pilot untuk uji UI. Fixture CI menggunakan data
buatan; CI tidak membuktikan bahwa login pilot atau sumber nyata sudah bekerja.

`companyReaderConfigured` berarti konfigurasi tersedia. Pembacaan yang berhasil
oleh pengguna aktif baru menghasilkan `dataConnected:true`. Jangan menganggap
health/config saja sebagai bukti koneksi atau isolasi PIC berhasil.
