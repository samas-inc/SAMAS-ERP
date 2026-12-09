# Envanter modülü

Envanter ekranı bu klasördeki iş katmanlarını kullanır. `components/product-catalog.tsx` ekran geçişlerini ve üst düzey UI durumunu koordine eder; iş kuralları ve tarayıcı erişimi modül dosyalarında tutulur.

## Sorumluluklar

- `types.ts`: envanterin ortak veri tipleri.
- `product-service.ts`: ürün API istekleri, form dönüşümü ve hata ayrıştırma. API adresi ve ürün sözleşmesi `src/lib/products.ts` ile tanımlıdır.
- `inventory-service.ts`: Cloudflare D1 envanter API'si, eski yerel kayıtların bir defalık aktarımı ve yenileme bildirimleri.
- `use-inventory-storage.ts`: D1 kategori/hareket verisini arayüze sunar ve diğer istemcilerle eşitlemek için periyodik yeniler.
- `barcode.tsx`: barkod değerlerini ve giriş etiketinin üst kısmında tek ürün görseli bulunan yazdırma etiketini üretir.
- `components/product-catalog.tsx`: ekran geçişleriyle birlikte metin alanı seçili değilken IN/OUT etiketlerini dinler; Enter/Tab son ekiyle veya okutma bittikten 500 ms sonra her geçerli kodu bir birim stok hareketi olarak kaydeder. Okuyucunun `IN*`/`OUT*` ayıracı `-` biçimine normalleştirilir.
- `stock-movement-modal.tsx`: tekli ve toplu stok hareketi form arayüzü.
- `stock-levels.ts`: hareketlerden mevcut stok miktarını ve kritik stok durumunu hesaplar.
- `stock-status-page.tsx`, `stock-adjustment-modal.tsx`: stok listesini ve miktar düzeltme akışını sunar.

## Değişiklik yönü

- Yeni envanter ekranları `src/features/inventory/` altında ayrı görünüm bileşenleri olarak eklenir.
- Ürün istekleri bileşenlerden doğrudan `fetch` edilmez; `product-service.ts` üzerinden yapılır.
- Kalıcı envanter verisi Cloudflare D1'de tutulur. Sayfa konumu URL parçasında saklanır; iş verisi yerel depolamaya yazılmaz.
- Barkod biçimi veya etiket ölçüsü değişiklikleri `barcode.tsx` ve yazdırma stillerinde tutulur; ürün formu barkod kodlamasını üstlenmez.
- Netum gibi klavye emülasyonlu okuyucuların IN/OUT kodları Enter veya Tab ile tamamlanabilir; son ek yoksa okutma bittikten 500 ms sonra otomatik tamamlanır. IN bir birim ekler, OUT bir birim düşer.
- Stok miktarı hareketlerden türetilir. Manuel stok düzeltmesi de fark kadar giriş/çıkış hareketi üretir; geçmiş kayıtların üstüne yazılmaz.
- Ürün görseli şu an yalnızca tarayıcı oturum belleğinde geçici URL olarak tutulur; bu modül backend'e ya da GitHub'a dosya yüklemez.
