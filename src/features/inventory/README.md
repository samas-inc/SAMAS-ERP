# Envanter modülü

Envanter ekranı bu klasördeki iş katmanlarını kullanır. `components/product-catalog.tsx` ekran geçişlerini ve üst düzey UI durumunu koordine eder; iş kuralları ve tarayıcı erişimi modül dosyalarında tutulur.

## Sorumluluklar

- `types.ts`: envanterin ortak veri tipleri.
- `product-service.ts`: ürün API istekleri, form dönüşümü ve hata ayrıştırma. API adresi ve ürün sözleşmesi `src/lib/products.ts` ile tanımlıdır.
- `inventory-service.ts`: Cloudflare D1 envanter API'si, eski yerel kayıtların bir defalık aktarımı, hareket güncelleme/silme ve yenileme bildirimleri.
- `use-inventory-storage.ts`: D1 kategori/hareket verisini arayüze sunar ve diğer istemcilerle eşitlemek için periyodik yeniler.
- `barcode.tsx`: barkod değerlerini ve giriş etiketinin üst kısmında tek ürün görseli bulunan yazdırma etiketini üretir.
- `components/product-catalog.tsx`: klavye emülasyonlu okuyucuyu uygulama odaktayken dinler; USB-Seri/COM modundaki okuyucuyu Web Serial üzerinden uygulama arka plandayken de okuyabilir. COM bağlantısı hareketler ekranındaki düğmeden bir kez yetkilendirilir, 9600 baud kullanır ve tarayıcı izniyle sonraki açılışlarda otomatik yeniden bağlanır. Enter/Tab son ekiyle veya son karakterden 500 ms sonra IN/OUT okutmasını bir birim stok hareketi olarak kaydeder. Okuyucunun `IN*`/`OUT*` ayıracı `-` biçimine normalleştirilir.
- `stock-movement-modal.tsx`: tekli ve toplu stok hareketi form arayüzü.
- `stock-levels.ts`: hareketlerden mevcut stok miktarını ve kritik stok durumunu hesaplar.
- `stock-status-page.tsx`, `stock-adjustment-modal.tsx`: stok listesini ve miktar düzeltme akışını sunar.
- Hareketler sayfasındaki ürün bazlı giriş/çıkış kartları, hareketleri ürün ve birim başına toplar.

## Değişiklik yönü

- Yeni envanter ekranları `src/features/inventory/` altında ayrı görünüm bileşenleri olarak eklenir.
- Ürün istekleri bileşenlerden doğrudan `fetch` edilmez; `product-service.ts` üzerinden yapılır.
- Kalıcı envanter verisi Cloudflare D1'de tutulur. Sayfa konumu URL parçasında saklanır; iş verisi yerel depolamaya yazılmaz.
- Barkod biçimi veya etiket ölçüsü değişiklikleri `barcode.tsx` ve yazdırma stillerinde tutulur; ürün formu barkod kodlamasını üstlenmez.
- Netum gibi klavye emülasyonlu okuyucuların IN/OUT kodları Enter veya Tab ile tamamlanabilir; son ek yoksa okutma bittikten 500 ms sonra otomatik tamamlanır. Bu modda tarayıcı odakta olmalıdır. Arka plan taraması için okuyucuyu USB-Seri/COM moduna alıp hareketler ekranında COM okuyucuyu bağlayın; Chromium tabanlı bir tarayıcıda sayfayı açık tutun. IN bir birim ekler, OUT bir birim düşer.
- Stok miktarı hareketlerden türetilir. Manuel stok düzeltmesi de fark kadar giriş/çıkış hareketi üretir; geçmiş kayıtların üstüne yazılmaz.
- Hareket düzenleme penceresindeki silme işlemi onay ister; silinen hareket stok hesabından da çıkarılır.
- Ürün görseli şu an yalnızca tarayıcı oturum belleğinde geçici URL olarak tutulur; bu modül backend'e ya da GitHub'a dosya yüklemez.
