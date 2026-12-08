# AUDIO MIXER — PROJECT STATUS & HANDOFF

> Dokumen serah-terima untuk melanjutkan AUDIO MIXER tanpa mengulang audit dari awal.
> Terakhir diperiksa: 8 Desember 2026.
> Repository: https://github.com/Kampung-Ombak/MixNmix
> Hosting: https://kampung-ombak.github.io/MixNmix/

## 1. Aturan pemeliharaan

1. Pertahankan mesin pemrosesan audio yang berjalan di browser. Jangan menulis ulang Web Audio/Tone processing hanya untuk integrasi akun atau transfer file.
2. Jangan menghapus atau mengubah antrean multi-audio, playback, deteksi BPM/nada, LUFS, trim, mastering, encoding MP3/WAV, penamaan file, metadata ID3, atau mekanisme ekspor.
3. Perubahan harus sesempit mungkin dan punya tes yang sesuai. Jangan mengubah fitur UI yang tidak diminta.
4. Jangan menambahkan Firebase, token CORE, API backend, penyimpanan cloud, bucket, DNS, atau layanan berbayar tanpa rencana dan persetujuan tersendiri.
5. Gunakan branch/PR untuk perubahan berikutnya. Jangan langsung mengubah `main`; GitHub Pages otomatis menerbitkan perubahan dari branch utama.
6. Setiap perubahan kode/konfigurasi harus dicatat di dokumen ini beserta commit, PR, tes, deployment, dan hal yang belum diuji.

## 2. Snapshot yang diverifikasi

- Branch utama: `main`.
- Commit main saat audit: `cbc013e4e1cfa5279fd00be8ed29077744523793`.
- File aplikasi utama: `index.html` (blob `e6dce0846c4254201e28275635e4e3fbb47f82c2`).
- Sumber lain: `.github/workflows/validate-static-app.yml`.
- Aplikasi merupakan halaman statis satu file dengan JavaScript inline. Library eksternal yang terlihat meliputi Tailwind CDN, lamejs, browser-id3-writer, dan Tone.js.
- Tidak ditemukan Firebase Auth, login anggota, client CORE, panggilan ke Worker SONGNMFY, localStorage, sessionStorage, IndexedDB, atau service worker pada snapshot yang diperiksa.

## 3. Fitur yang harus tetap berjalan

- Impor satu atau banyak file audio melalui pemilih file/drag and drop.
- Antrean audio; setiap lagu diproses secara berurutan.
- Playback, visualizer, analisis BPM dan nada, pembacaan LUFS, trim, mastering, tempo, dan pengaturan ekspor.
- Ekspor hasil ke MP3 atau WAV, termasuk encoding dan metadata MP3.
- Pilihan folder ekspor melalui File System Access API saat tersedia; fallback ke unduhan browser.
- Penamaan output unik untuk antrean batch dan status sukses/gagal per lagu.

Catatan: pemeriksaan ini bersifat statis. Jangan menganggap semua jalur pemrosesan/audio perangkat telah diuji hanya dari CI.

## 4. Batas integrasi tiga aplikasi

Alur target proyek adalah SONGNMFY → AUDIO MIXER → AUDIONMIX. AUDIO MIXER tetap pemilik mesin mastering/audio processing.

AUDIO MIXER dan AUDIONMIX saat ini menggunakan alamat berbeda tetapi satu browser origin:

`https://kampung-ombak.github.io`

Folder/path repository yang berbeda bukan isolasi browser. Sebelum memasukkan account bearer token ke kedua aplikasi, pemilik harus memilih origin terpisah atau secara eksplisit menerima model satu trust boundary. Sampai itu diputuskan:

- Jangan menyimpan token di localStorage, sessionStorage, IndexedDB, atau Cache Storage.
- Jangan menambahkan Firebase/CORE auth ke AUDIO MIXER.
- Impor, proses, dan ekspor audio harus tetap berjalan tanpa layanan login.
- Pertukaran manual melalui file lokal tidak boleh mengubah atau menghapus file sumber.

CORE memiliki draft kontrak metadata handoff dan client sesi app-scoped. Belum ada storage provider atau jalur transfer file live yang dipilih. Lihat [CORE integration audit](https://github.com/Kampung-Ombak/SONGNMFY-CORE/blob/feat/handoff-metadata-service/docs/APP-INTEGRATION-AUDIT.md).

## 5. Validasi dan deployment

- Static validation: [GitHub Actions run 47864907596](https://github.com/Kampung-Ombak/MixNmix/actions/runs/47864907596) completed/success pada commit main yang tercatat. Workflow memeriksa sintaks JavaScript inline dan keberadaan asset; ini bukan uji runtime audio.
- GitHub Pages deployment: [run 47864903554](https://github.com/Kampung-Ombak/MixNmix/actions/runs/47864903554) completed/success pada commit `cbc013e4e1cfa5279fd00be8ed29077744523793`.
- Tidak ada perubahan source atau deployment Production dalam PR dokumentasi handoff ini.

## 6. Langkah berikutnya

1. Pertahankan fungsi audio dan ekspor saat mengembangkan transfer metadata.
2. Rancang format transfer lokal yang dapat memverifikasi nama, tipe, ukuran, dan SHA-256 tanpa menganggap metadata sebagai bukti identitas atau otorisasi.
3. Jangan mengaktifkan login CORE sampai batas origin AUDIO MIXER/AUDIONMIX diputuskan dan E2E Preview selesai.
4. Jika implementasi transfer dibuat, kerjakan dengan mock/sample file dulu dan uji file asli tetap utuh serta output baru terpisah.
5. Jangan memilih storage provider atau mengaktifkan billing tanpa perbandingan biaya/free quota dan persetujuan.

## 7. Log perubahan

### 2026-12-08 — Menambahkan dokumen status/handoff proyek
- Branch: `docs/project-handoff-status`.
- Perubahan: menambahkan dokumen ini berdasarkan audit read-only main.
- Kode aplikasi: tidak diubah.
- Pengujian: GitHub Actions [run 48040983437](https://github.com/Kampung-Ombak/MixNmix/actions/runs/48040983437) completed/success pada commit `36af3449e35399f65bbce49d2b4a676f064c2b28`; 6 inline script blocks dan pemeriksaan asset entry lulus. Ini static validation, bukan tes playback/audio runtime.
- Deployment: tidak dilakukan; PR belum digabung.
- Risiko tersisa: belum ada browser runtime/audio regression test pada audit ini; integrasi akun dan storage belum aktif.
