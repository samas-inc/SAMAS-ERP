# Envanter modülü

Envanter ekranı bu klasördeki iş katmanlarını kullanır. `components/product-catalog.tsx` ekran geçişlerini ve üst düzey UI durumunu koordine eder; iş kuralları ve tarayıcı erişimi modül dosyalarında tutulur.

## Sorumluluklar

- `types.ts`: envanterin ortak veri tipleri.
- `product-service.ts`: ürün API istekleri, form dönüşümü ve hata ayrıştırma. API adresi ve ürün sözleşmesi `src/lib/products.ts` ile tanımlıdır.
- `browser-storage.ts`: yerel depolama anahtarları, kayıt doğrulama ve değişiklik bildirimleri.
- `use-inventory-storage.ts`: yerel kategori/hareket verisini SSR uyumlu React store olarak sunar.
- `barcode.tsx`: barkod değerlerini ve yazdırma etiketini üretir.
- `stock-movement-modal.tsx`: tekli ve toplu stok hareketi form arayüzü.
- `stock-levels.ts`: hareketlerden mevcut stok miktarını ve kritik stok durumunu hesaplar.
- `stock-status-page.tsx`, `stock-adjustment-modal.tsx`: stok listesini ve miktar düzeltme akışını sunar.

## Değişiklik yönü

- Yeni envanter ekranları `src/features/inventory/` altında ayrı görünüm bileşenleri olarak eklenir.
- Ürün istekleri bileşenlerden doğrudan `fetch` edilmez; `product-service.ts` üzerinden yapılır.
- Tarayıcı saklama kuralları ve doğrulaması `browser-storage.ts` içinde kalır. Kalıcı backend eklendiğinde ekranların depolama ayrıntısını bilmemesi için bu sınır korunur.
- Barkod biçimi veya etiket ölçüsü değişiklikleri `barcode.tsx` ve yazdırma stillerinde tutulur; ürün formu barkod kodlamasını üstlenmez.
- Stok miktarı hareketlerden türetilir. Manuel stok düzeltmesi de fark kadar giriş/çıkış hareketi üretir; geçmiş kayıtların üstüne yazılmaz.
- Ürün görseli şu an yalnızca tarayıcı oturum belleğinde geçici URL olarak tutulur; bu modül backend'e ya da GitHub'a dosya yüklemez.
