# Dashboard iBox Lippo Plaza Kendari (Site X089)

Website statis **Executive Dashboard Report** bertema **Sleek Dark Mode** yang siap langsung di-deploy ke **GitHub Pages**.

## Fitur Utama

- **Navbar Responsif & Sidebar Navigasi** (dengan hamburger drawer untuk mobile):
  - `Dashboard` — Ringkasan KPI Toko (MtD, Estimasi, %Estimasi, GAP, Target Daily, Kolom Insight otomatis), 4 chart interaktif, & tabel KPI pillar.
  - `Performance Store` — Breakdown 9 pillar (iPhone, MacBook, iPad, Watch, Boltech, Medpoin, Telkomsel, Indosat, XL), perbandingan pencapaian staff, filter pillar, dan tabel transaksi paginated.
  - `Staff` — 5 profil staff aktif dengan **fitur upload foto profil** (auto center-crop & tersimpan di browser), leaderboard, bobot kontribusi, Boltech AR%, dan analisa coaching otomatis.
  - `Payment` — Rekap otomatis catatan pembayaran dari kolom `Remark` (`Redeem Point`, `CCLN`, `Pre-Order`, `Koreksi Payment`) + uploader Excel **Data Payment** (format X089).
  - `Monitoring Stock` — Analisis live **Sell-Out Velocity & Fast/Slow Moving SKU** + uploader Excel **Data Stock** untuk sisa stok on-hand & estimasi *Days of Supply (DoS)*.
- **Toggle Gross / SRP** — Beralih instan antara nilai Gross (ex-PPN 11%) dan SRP (include PPN).
- **Global Search Bar** (shortcut `/`) — Cari semua teks di website (staff, pillar, produk/SKU, nomor POS, remark) lengkap dengan dropdown lompat-bagian dan highlight teks.
- **Upload File Excel / CSV** (`.xlsx`, `.xls`, `.csv`) via **SheetJS** dengan *Auto-Detect* untuk Sales Report, Data Payment, atau Data Stock. Data tersimpan otomatis di **IndexedDB**.
- **Tombol Refresh (Dual-Mode)** — Sinkronisasi ulang dari `./data/dashboard-data.json` atau tarik data live dari **URL CSV Publik Google Sheets / Apps Script** yang dikonfigurasi di sidebar pengaturan.
- **Sidebar Khusus Settings** — Atur Target Bulanan Overall, Target per Pillar, override Hari Berjalan, tambah/ubah/hapus Staff & bobot kontribusi, serta Export/Import konfigurasi JSON.
- **Animasi Halus** — **GSAP**, **Lenis Smooth Scroll**, dan efek hover **Motion Card**.

## Struktur Folder

```text
Dashboard/
├── index.html               # Struktur semantik utama & CDN libraries
├── style.css                # Sistem desain Sleek Dark Mode responsif
├── script.js                # Engine analytics, chart, Excel parser, sync & UI
├── assets/
│   └── favicon.svg          # Logo & favicon (relative path)
├── data/
│   ├── dashboard-data.json  # Dataset transaksi bersih (Juli–Desember 2026)
│   ├── default-config.json  # Target & daftar 5 staff default
│   └── initial-data.js      # Bundle initial load cepat (tanpa CORS)
├── scripts/
│   └── build_data.py        # Helper regenerate JSON/JS dari file Excel Google Sheets
├── .nojekyll                # Menonaktifkan Jekyll di GitHub Pages
└── README.md
```

## Pembersihan Data Otomatis

- **Normalisasi ERO**: Menghapus prefix NIK (contoh: `8202403521 - Elisa` → `Elisa`).
- **Auto-Fix `Gross`**: 13 baris pada tanggal `19/12/2026` bernilai `##########` dikoreksi otomatis dengan rumus `SRP ÷ 1,11` (PPN 11%).
- **Klasifikasi Pillar Akurat**: Memastikan produk aksesoris seperti *Lamina Platinum TG* tidak salah masuk ke operator *Indosat Platinum*.

## Deploy ke GitHub Pages

1. Buka tab **Settings → Pages** di repo ini.
2. Pada bagian **Build and deployment**, pilih **Source: Deploy from a branch**.
3. Pilih branch **`main`** dan folder **`/ (root)`**, lalu klik **Save**.
4. Website akan aktif di `https://rockers77.github.io/Dashboard/`.

## Memperbarui Data Default Repo dari Excel Baru

```bash
python3 ./scripts/build_data.py /path/to/Dashboard.xlsx
```

Perintah di atas otomatis memperbarui `data/dashboard-data.json`, `data/default-config.json`, dan `data/initial-data.js`.
