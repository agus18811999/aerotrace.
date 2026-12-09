# AeroTrace · Flight Deck & Peta Kepadatan
Dashboard pelacakan pesawat dengan atlas dan globe putar dengan citra permukaan Bumi NASA Blue Marble, favorit lokal, fitur ikuti pesawat, replay sesi, serta panel detail dengan foto atau ilustrasi berlabel. Tanpa login di dashboard.

## Coba sekarang
Buka `index.html` di browser. Mode Demo, atlas, globe, pencarian, dan ilustrasi pesawat bisa dipakai offline. HTML, CSS (termasuk utilitas Tailwind yang sudah dikompilasi), dan vanilla JavaScript berada dalam file yang sama. Tidak perlu Node.js, npm, framework, atau CDN untuk membuka file.

## Ikuti dan putar ulang
- Pilih pesawat dan tekan **Ikuti pesawat** agar globe menyesuaikan ke posisi baru. Geser peta atau tekan **Berhenti ikuti** untuk berhenti.
- Tekan **Simpan favorit** untuk menyimpan pilihan di browser. Favorit demo dan live disimpan terpisah.
- **Replay sesi** muncul setelah minimal dua titik berbeda untuk pesawat terpilih. Tekan Putar atau geser slider untuk melihat waktu, ketinggian dan kecepatan yang benar-benar tercatat di sesi. Tidak ada interpolasi atau riwayat sebelum sesi.

- Di Replay, pilih **Ketinggian** atau **Kecepatan** pada grafik. Klik atau ketuk grafik untuk menjeda playback dan melompat ke titik terekam terdekat; slider mendukung keyboard. Grafik memakai jam UTC dan tidak menambah panggilan API.

## Bandingkan dua pesawat
Pilih pesawat melalui peta atau daftar, lalu tekan **+ Bandingkan** di detail. Ulangi untuk pesawat kedua. Panel memperbarui metrik dari snapshot radar yang sama; jika pesawat tidak ada di snapshot terbaru, nilai terakhir ditandai dan disertai waktu UTC. Pilihan Demo dan Live tidak dicampur. Tidak ada panggilan API baru.

## Flight Deck dan Peta Kepadatan
- **Flight Deck:** pilih pesawat, tunggu dua titik, buka **Replay sesi → Flight Deck**. Putar atau geser slider untuk memperbarui instrumen. Panel memakai snapshot, bukan tampilan kokpit asli, dan tidak menaksir sikap pesawat.
- **Kepadatan:** tekan **Kepadatan** di bilah peta. Warna membandingkan jumlah pesawat antararea dalam snapshot yang dimuat. Klik salah satu titik ramai untuk fokus ke peta. Atlas dan Globe didukung. Lapisan dijeda saat Replay lalu dipulihkan. Angkanya bukan total trafik sebenarnya; cakupan tergantung data radar yang diterima.
- Kedua fitur dapat dicoba di mode Demo, tanpa API atau dependensi tambahan.

## Mode Live di Vercel, tanpa Node.js lokal
1. Ekstrak ZIP. Taruh isi folder ini di root repositori Git, dengan `index.html`, `api/` dan `lib/` sejajar. Jangan mengunggah `index.html` saja kalau ingin mode live.
2. Impor repositori ke [Vercel](https://vercel.com/new). Pilih Framework Preset **Other** dan jangan isi build command atau install command. Gunakan folder yang berisi `index.html` sebagai Root Directory. Paket tidak memerlukan package.json; fungsi .mjs menggunakan Vercel Edge Runtime.
3. Jika punya kredensial OpenSky, masukkan `OPENSKY_CLIENT_ID` dan `OPENSKY_CLIENT_SECRET` di **Project Settings → Environment Variables**, bukan di HTML atau Git. Keduanya boleh kosong untuk percobaan anonim bila penyedia mengizinkan. Atur `ADSBDB_ENABLED=false` jika tidak ingin lookup foto/model/rute.
4. Setelah deploy (atau redeploy setelah menambah variabel), buka domain proyek. `/api/health` menampilkan konfigurasi runtime tanpa membocorkan kredensial. Pada dashboard pilih **Live ADS-B**.

## Jadwal dan status penerbangan
1. Buat atau gunakan API key [Aviationstack](https://aviationstack.com/). Tambahkan `AVIATIONSTACK_API_KEY` di **Vercel Project Settings → Environment Variables**, lalu deploy ulang. Jangan masukkan key ke HTML, Git, atau chat.
2. Cari nomor penerbangan IATA (contoh: `GA200`) atau ICAO (contoh: `GIA200`) dari kotak **Cek status penerbangan**. Tanggal opsional membantu membedakan dua penerbangan bernomor sama. Pencarian juga tersedia untuk penerbangan yang tidak ada di peta.
3. Hasil menampilkan status dari provider dan jam terjadwal, estimasi, aktual, serta delay bila dilaporkan. Status telemetri **Mengudara / Di darat** tetap berbeda dari status operasi penerbangan.
4. Box ini menggunakan `/api/status` hanya saat diminta. Pencarian teliti membantu menghemat kuota. Filter tanggal tidak menambah cakupan riwayat atau jadwal jauh ke depan. Cek [kuota dan lisensi Aviationstack](https://aviationstack.com/pricing) sebelum menjadikan dashboard publik; cache memori edge hanya berlaku pada instans aktif.

## Cara membaca datanya
- Posisi, kecepatan, ketinggian dan track berasal dari snapshot OpenSky. Cakupan tergantung penerima dan kuota. Cache Edge berlaku pada instans aktif dan tidak dijamin dibagi lintas instans. Umur data dan kondisi stale ditampilkan.
- Tipe, registrasi, foto, dan rute referensi dicari hanya saat sebuah pesawat live dipilih, bila tersedia. Foto memakai Airport-Data.com melalui referensi adsbdb. Jika foto tidak tersedia atau gagal dimuat, aplikasi menampilkan ilustrasi berlabel. Pasangan bandara dari callsign adalah referensi, bukan konfirmasi tujuan penerbangan yang sedang aktif.
- Mode Demo sepenuhnya sintetis. Citra NASA Blue Marble adalah komposit historis Desember 2004, bukan citra langsung atau peta navigasi. Jika tekstur gagal dimuat, peta Natural Earth tampil sebagai cadangan.
- Mode demo, atlas, globe, dan ilustrasi sudah diuji di browser. Uji API dengan respons tiruan lulus. Paket belum dideploy ke Vercel; OpenSky dan Aviationstack belum terverifikasi dengan kredensial produksi.

Citra: [NASA Blue Marble Next Generation, Topography and Bathymetry](https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-topography-bathymetry/), NASA Earth Observatory / Reto Stöckli.

Referensi: [Aviationstack API](https://apilayer.portal.swaggerhub.com/aviationstack/docs/api-documentation), [OpenSky REST API](https://openskynetwork.github.io/opensky-api/rest.html), [adsbdb](https://www.adsbdb.com/), [Airport-Data.com](https://www.airport-data.com/), [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/), [Vercel Edge Runtime](https://vercel.com/docs/functions/runtimes/edge). Tinjau ketentuan data sebelum penggunaan komersial atau publik.
