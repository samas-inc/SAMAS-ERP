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
2. Cloudflare hesabını Wrangler'a bağlayın: `npx wrangler login`
3. Cloudflare Dashboard > Workers & Pages bölümünde hesabın `workers.dev` alt alan adını bir kez kaydedin. Yerel uzak-D1 bağlantısı Wrangler'ın bu alt alan adını kullanır.
4. D1 şemasını uzaktaki veritabanına uygulayın: `npm run d1:migrate:remote`
5. Bir terminalde API'yi başlatın: `npm run dev:api`
6. İkinci terminalde arayüzü başlatın: `npm run dev`
7. Arayüzü `http://localhost:3000` adresinde açın.

Worker yerelde çalışır; `wrangler.toml` içindeki `remote = true` ayarı ürün
kayıtlarını Cloudflare'daki D1'e bağlar. API yerel `127.0.0.1:8787` adresinden
sunulur. `NEXT_PUBLIC_API_URL` değiştirilmezse arayüz bu yerel API'yi kullanır.
`npm run dev:api`, `workers.dev` adresini yalnızca bu süreç için proxy
istisnasına ekler; API sadece `127.0.0.1` üzerinde dinler.
`workers.dev` hesabı tanımlı olsa da Worker yayını kapalıdır; yerel geliştirme
API'si herkese açık bir Cloudflare URL'si oluşturmaz.
Yerel, geçici D1 kullanmak için `remote = true` satırını kaldırıp
`npm run d1:migrate:local` komutunu uygulayın.

Kategori, stok hareketi ve ürün görseli verileri şu an tarayıcıda/oturumda
tutuluyor; yalnızca ürün kartları D1'e yazılıyor.

## Yayına alma

> **Güvenlik notu:** İlk sürümde kullanıcı girişi ve yetkilendirme yoktur.
> CORS tek başına güvenlik sağlamaz. Bu adımlarla yalnızca erişimi kontrollü
> önizleme ortamı kurun; gerçek stok verisi koymadan ve kimlik doğrulamayı
> eklemeden uygulamayı herkese açık üretim ortamına almayın.

1. Önce uygulamaya kimlik doğrulama ekleyin veya API'yi Cloudflare Access ile koruyun.
2. Güvenli alan adı/route ve CORS origin'lerini yapılandırın.
3. Ardından `npm run deploy:api` ile Worker'ı yayınlayıp frontend'in
   `NEXT_PUBLIC_API_URL` değişkenini korumalı API adresine yönlendirin.

Worker'da kullanıcı doğrulaması henüz olmadığı için `workers_dev = false` ile
herkese açık `workers.dev` yayını kapalıdır. CORS tek başına erişim kontrolü
sağlamaz; kimlik doğrulama veya Access kurulmadan Worker'ı herkese açık yayınlamayın.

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
