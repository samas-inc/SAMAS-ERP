const MAX_UPLOAD_BYTES = 1_000_000;
const MAX_SOURCE_BYTES = 5 * 1024 * 1024;
const MAX_IMAGE_DIMENSION = 1400;

function readAsDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Görsel okunamadı."));
    reader.onload = () => typeof reader.result === "string"
      ? resolve(reader.result)
      : reject(new Error("Görsel okunamadı."));
    reader.readAsDataURL(blob);
  });
}

export async function prepareProductImage(file: File) {
  if (!file.type.startsWith("image/")) throw new Error("Lütfen bir görsel dosyası seçin.");
  if (file.size > MAX_SOURCE_BYTES) throw new Error("Görsel en fazla 5 MB olabilir.");

  const image = await createImageBitmap(file);
  const scale = Math.min(1, MAX_IMAGE_DIMENSION / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Görsel işlenemedi.");
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();

  for (const quality of [0.84, 0.72, 0.6, 0.48]) {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", quality));
    if (blob && blob.size <= MAX_UPLOAD_BYTES) return readAsDataUrl(blob);
  }
  throw new Error("Görsel sıkıştırıldıktan sonra 1 MB sınırını aşıyor.");
}

export async function uploadProductImage(productId: string, imageData: string) {
  const response = await fetch("/api/github/product-images", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ productId, imageData }),
  });
  const result = await response.json() as { imageUrl?: string; error?: string };
  if (!response.ok || !result.imageUrl) {
    throw new Error(result.error ?? "Ürün görseli GitHub’a kaydedilemedi.");
  }
  return result.imageUrl;
}
