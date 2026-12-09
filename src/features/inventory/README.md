# Envanter modülü

Envanter ekranı bu klasördeki iş katmanlarını kullanır. `components/product-catalog.tsx` ekran geçişlerini ve üst düzey UI durumunu koordine eder; iş kuralları ve tarayıcı erişimi modül dosyalarında tutulur.

## Sorumluluklar

- `types.ts`: envanterin ortak veri tipleri.
- `product-service.ts`: ürün API istekleri, form dönüşümü ve hata ayrıştırma. API adresi ve ürün sözleşmesi `src/lib/products.ts` ile tanımlıdır.
- `inventory-service.ts`: Cloudflare D1 envanter API'si, eski yerel kayıtların bir defalık aktarımı, hareket güncelleme/silme ve yenileme bildirimleri.
- `use-inventory-storage.ts`: D1 kategori/hareket verisini arayüze sunar ve diğer istemcilerle eşitlemek için periyodik yeniler.
- `barcode.tsx`: barkod değerlerini ve giriş etiketinin üst kısmında tek ürün görseli bulunan yazdırma etiketini üretir.
- `components/product-catalog.tsx`: klavye emülasyonlu okuyucuyu uygulama odaktayken dinler; COM okuyucu eşleştirme arayüzü `windows-scanner-pairing.tsx` içindedir. Barkod klavye modunda Enter/Tab son ekiyle veya son karakterden 500 ms sonra bir birim stok hareketi kaydedilir.
- `public/samas-erp-scanner.ps1`: Windows COM okuyucu yardımcısı. PWA'da kısa ömürlü eşleştirme koduyla yetkilendirilir; okuyucu anahtarı Windows kullanıcısına özel DPAPI ile korunur. Yardımcı 9600 baud ve 8N1 kullanır; okuyucu farklı seri ayarları istiyorsa komut satırında `-BaudRate` ile ayarlanabilir. `-DtrEnable` ve `-RtsEnable` seçenekleri, bu hatları gerektiren cihazlar içindir.
- `stock-movement-modal.tsx`: tekli ve toplu stok hareketi form arayüzü.
- `stock-levels.ts`: hareketlerden mevcut stok miktarını ve kritik stok durumunu hesaplar.
- `stock-status-page.tsx`, `stock-adjustment-modal.tsx`: stok listesini ve miktar düzeltme akışını sunar.
- Hareketler sayfasındaki ürün bazlı giriş/çıkış kartları, hareketleri ürün ve birim başına toplar.

## Değişiklik yönü

- Yeni envanter ekranları `src/features/inventory/` altında ayrı görünüm bileşenleri olarak eklenir.
- Ürün istekleri bileşenlerden doğrudan `fetch` edilmez; `product-service.ts` üzerinden yapılır.
- Kalıcı envanter verisi Cloudflare D1'de tutulur. Sayfa konumu URL parçasında saklanır; iş verisi yerel depolamaya yazılmaz.
- Barkod biçimi veya etiket ölçüsü değişiklikleri `barcode.tsx` ve yazdırma stillerinde tutulur; ürün formu barkod kodlamasını üstlenmez.
- Klavye emülasyonlu okuyucular yalnızca uygulama/tarayıcı odaktayken çalışır. Bilgisayarda uygulama arka plandayken COM okutmak için hareketler ekranındaki **Windows COM okuyucu** panelinden PowerShell yardımcısını indirin, tek kullanımlık eşleştirme kodu oluşturup kopyalanan komutu Windows PowerShell'de çalıştırın ve listeden COM portunu seçin. Yardımcı çalışırken PowerShell penceresi açık veya küçültülmüş kalmalıdır; bilgisayar uykuya geçerse ya da bağlantı kesilirse hareketleri yerel kuyrukta tutup bağlantı geri geldiğinde yeniden gönderir. Varsayılan seri ayarı 9600 baud, 8N1'dir. Gerekirse `-PortName COM4 -BaudRate 115200`, `-DtrEnable` veya `-RtsEnable` seçeneklerini komuta ekleyin; doğru değerler okuyucunun seri port ayarına bağlıdır. IN barkodu bir birim ekler, OUT barkodu bir birim düşer.
- Eşleştirilen okuyucu yalnızca barkod okutma uç noktasına erişebilir; PWA'daki okuyucu listesi erişimi iptal eder. Yerel okutma kuyruğu `%APPDATA%\SAMAS-ERP\scanner-outbox.jsonl` dosyasında tutulur. Gerçek COM cihazı, baud/parite ve DTR/RTS ayarları fiziksel okuyucuyla doğrulanmalıdır.
- Stok miktarı hareketlerden türetilir. Manuel stok düzeltmesi de fark kadar giriş/çıkış hareketi üretir; geçmiş kayıtların üstüne yazılmaz.
- Hareket düzenleme penceresindeki silme işlemi onay ister; silinen hareket stok hesabından da çıkarılır.
- Ürün görseli şu an yalnızca tarayıcı oturum belleğinde geçici URL olarak tutulur; bu modül backend'e ya da GitHub'a dosya yüklemez.
