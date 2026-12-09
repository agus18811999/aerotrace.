# AeroTrace: backend Google Apps Script
Browser tetap membuka domain AeroTrace di Vercel. OpenSky dan Aviationstack dipanggil dari Google, bukan langsung dari Vercel. Vercel mempertahankan endpoint situs dan meneruskan permintaan yang diizinkan melalui POST, tanpa pernah menaruh secret di HTML atau JavaScript browser. ADSB.lol regional tetap opsi terpisah dan tidak membutuhkan key baru.

## A. Siapkan Apps Script
1. Buka [Google Apps Script](https://script.google.com/home). Buat proyek baru, ganti isi `Code.gs` dengan file dalam paket, lalu simpan.
2. Di **Project Settings → Script properties**, tambahkan properti berikut. Isi hanya nilainya, tanpa tanda kutip.
   - `OPENSKY_CLIENT_ID`: ID OpenSky yang masih aktif.
   - `OPENSKY_CLIENT_SECRET`: secret OpenSky baru apabila yang lama pernah terlihat di screenshot.
   - `AVIATIONSTACK_API_KEY`: key dari dashboard Aviationstack.
   - `AEROTRACE_BRIDGE_SECRET`: rahasia baru berupa **64 karakter heksadesimal huruf kecil**. Dari Terminal macOS, buat dengan `openssl rand -hex 32`. Simpan privat; nilainya harus sama persis di Vercel. Jangan kirim melalui chat/GitHub.
3. Klik **Deploy → New deployment → Web app**. Pilih **Execute as: Me** dan **Who has access: Anyone**. Jika akun organisasi tidak mengizinkan akses Anyone, jangan longgarkan kebijakan organisasi; hubungi admin atau gunakan akun pribadi yang memang boleh dipakai. Izinkan akses yang diminta Google dan salin URL web app berakhiran **`/exec`**, bukan `/dev`.
4. Tidak perlu klik Run pada editor untuk memulai radar. Apps Script menjalankan `doPost` saat Vercel mengirim permintaan sah. Jika URL dibuka langsung di browser, kode `gas_post_required` memang diharapkan; halaman itu sendiri bukan tes data.

## B. Sambungkan Vercel yang sudah ada
1. Di **Vercel → AeroTrace → Environment Variables**, tambahkan untuk **Production**:
   - `GAS_WEB_APP_URL` = URL `/exec` Apps Script.
   - `AEROTRACE_BRIDGE_SECRET` = rahasia yang sama seperti Script Properties.
   - Variabel timeout OpenSky lama tetap dihormati; jika masih `20000`, boleh dibiarkan untuk tes pertama.
2. Ekstrak ZIP, lalu commit ke branch produksi repo AeroTrace. Yang diunggah ke repo adalah **isi folder `vercel`** dengan `index.html`, `api`, dan `lib` sejajar di root repo. Jangan unggah kredensial. Simpan commit lama agar mudah rollback. Sumber lama tidak lagi dipanggil langsung untuk Jadwal/OpenSky pada paket ini. Variabel provider lama di Vercel boleh tetap sementara untuk rollback, tetapi tidak digunakan oleh jalur baru.
3. Tunggu **Ready** (redeploy Production bila perlu setelah mengganti variabel). Di browser, buka AeroTrace: **Live ADS-B → OpenSky · Global**, serta **Jadwal** untuk pencarian nomor penerbangan. Pilih **ADSB.lol · Regional** jika OpenSky belum merespons.
4. Pemeriksaan: `/api/health` dengan `bridgeConfigured:true` hanya berarti URL dan format rahasia terbaca; tidak berarti Google/provider sudah berhasil. Bukti sebenarnya adalah respons data dari `/api/flights?source=opensky` dan `/api/status?flight=GA200`. Jangan kirim header, isi Script Properties, atau secret saat meminta bantuan.

[Aplikasi web Apps Script](https://developers.google.com/apps-script/guides/web) · [Script Properties](https://developers.google.com/apps-script/guides/properties) · [UrlFetchApp](https://developers.google.com/apps-script/reference/url-fetch/url-fetch-app). Perpindahan server memperbolehkan uji koneksi yang berbeda, tetapi tidak menjamin kuota atau koneksi provider akan tersedia.
