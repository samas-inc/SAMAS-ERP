# Samas ERP

Ürün kartı yönetimi için Next.js arayüzü ve Cloudflare Worker + D1 API'si.
İlk sürüm ürün oluşturma, düzenleme, arama, kategoriye göre filtreleme ve
arşivleme işlemlerini içerir. Stok miktarı bu sürümde tutulmaz; sonraki adımda
stok giriş/çıkış hareketlerinden hesaplanacaktır.

## Gereksinimler

- Node.js 20.9 veya üzeri
- Cloudflare hesabı (D1 ve Workers)
- Vercel hesabı (arayüz yayını)

## Yerel geliştirme ve Cloudflare D1

1. Bağımlılıkları kurun: `npm install`
2. `.env.local` dosyası oluşturup `PANEL_USERNAME` ve `PANEL_PASSWORD` değerlerini belirleyin. `SESSION_SECRET` geliştirmede otomatik ayarlanır.
3. Cloudflare hesabını Wrangler'a bağlayın: `npx wrangler login`
4. D1 şemasını uzaktaki veritabanına uygulayın: `npm run d1:migrate:remote`
5. Bir terminalde API'yi başlatın: `npm run dev:api`
6. İkinci terminalde arayüzü başlatın: `npm run dev`
7. `http://localhost:3000` adresinde belirlediğiniz kullanıcı adı/şifreyle giriş yapın.

Worker yerelde çalışır; `wrangler.toml` içindeki `remote = true` ayarı ürün
kayıtlarını Cloudflare'daki D1'e bağlar. API yerel `127.0.0.1:8787` adresinden
sunulur. Arayüz istekleri Next.js API katmanından geçirir ve oturum olmadan
Cloudflare API'sine ulaşamaz.
`npm run dev:api`, `workers.dev` adresini yalnızca bu süreç için proxy
istisnasına ekler; API sadece `127.0.0.1` üzerinde dinler.
`workers.dev` hesabı tanımlı olsa da Worker yayını kapalıdır; yerel geliştirme
API'si herkese açık bir Cloudflare URL'si oluşturmaz.
Yerel, geçici D1 kullanmak için `remote = true` satırını kaldırıp
`npm run d1:migrate:local` komutunu uygulayın.

Kategori ve stok hareketi verileri tarayıcıda tutulur. Ürün kartları ve görsel
adresleri Cloudflare D1'e yazılır; yeni ürün görselleri GitHub deposunda saklanır.

## Yayına alma

Üretim girişi için Vercel'de `PANEL_USERNAME`, `PANEL_PASSWORD`, `SESSION_SECRET`
`CLOUDFLARE_API_URL` ve `GITHUB_CONTENTS_TOKEN` ortam değişkenlerini tanımlayın.
`GITHUB_CONTENTS_TOKEN`, yalnızca `samas-inc/SAMAS-ERP` deposu için Contents okuma/yazma
izni olan bir fine-grained token olmalıdır. Aynı güçlü `SESSION_SECRET`
değerini Cloudflare Worker secret'ı olarak da ayarlayın (`npx wrangler secret put
SESSION_SECRET`). Ardından `npm run deploy:api` ile Worker'ı yayınlayın ve Worker'ın
`workers.dev` URL'sini Vercel'deki `CLOUDFLARE_API_URL` olarak girip frontend'i
yeniden dağıtın. Worker ürün isteklerinde Vercel sunucusunun imzaladığı oturumu
doğrular; tarayıcı API anahtarını veya imzalama anahtarını görmez.
Yüklenen görseller `public/product-images` altına commit edilir ve herkese açık
GitHub deposunda yayınlanır; bu commitler Vercel üretim dağıtımını da tetikleyebilir.

Worker istekleri doğrular; stok kodları büyük/küçük harfe duyarsız ve benzersizdir.
Ürün silme işlemi kaydı fiziksel olarak silmez, arşivler. Böylece ileride stok
hareketi geçmişiyle ilişki korunabilir.

## Komutlar

- `npm run dev` — Next.js geliştirme sunucusu
- `npm run dev:api` — Yerel Cloudflare Worker ve D1
- `npm run d1:migrate:local` — Yerel D1 migrasyonları
- `npm run d1:migrate:remote` — Uzak D1 migrasyonları
- `npm run build` — Vercel üretim derlemesi
- `npm run lint` — ESLint
- `npm run typecheck` — TypeScript denetimi
