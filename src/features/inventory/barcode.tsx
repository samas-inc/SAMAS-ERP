const code39Patterns: Record<string, string> = {
  "0": "nnnwwnwnn", "1": "wnnwnnnnw", "2": "nnwwnnnnw", "3": "wnwwnnnnn", "4": "nnnwwnnnw",
  "5": "wnnwwnnnn", "6": "nnwwwnnnn", "7": "nnnwnnwnw", "8": "wnnwnnwnn", "9": "nnwwnnwnn",
  A: "wnnnnwnnw", B: "nnwnnwnnw", C: "wnwnnwnnn", D: "nnnnwwnnw", E: "wnnnwwnnn",
  F: "nnwnwwnnn", G: "nnnnnwwnw", H: "wnnnnwwnn", I: "nnwnnwwnn", J: "nnnnwwwnn",
  K: "wnnnnnnww", L: "nnwnnnnww", M: "wnwnnnnwn", N: "nnnnwnnww", O: "wnnnwnnwn",
  P: "nnwnwnnwn", Q: "nnnnnnwww", R: "wnnnnnwwn", S: "nnwnnnwwn", T: "nnnnwnwwn",
  U: "wwnnnnnnw", V: "nwwnnnnnw", W: "wwwnnnnnn", X: "nwnnwnnnw", Y: "wwnnwnnnn",
  Z: "nwwnwnnnn", "-": "nwnnnnwnw", ".": "wwnnnnwnn", " ": "nwwnnnwnn",
  "$": "nwnwnwnnn", "/": "nwnwnnnwn", "+": "nwnnnwnwn", "%": "nnnwnwnwn", "*": "nwnnwnwnn",
};

const turkishToAscii: Record<string, string> = {
  Ç: "C", Ğ: "G", İ: "I", Ö: "O", Ş: "S", Ü: "U",
};

export function barcodeValue(prefix: "IN" | "OUT", sku: string) {
  const asciiSku = sku.trim().toLocaleUpperCase("tr-TR").replace(/[ÇĞİÖŞÜ]/g, (character) => turkishToAscii[character]).replace(/[^0-9A-Z. $/+%-]/g, "-");
  return `${prefix}-${asciiSku}`;
}

function barcodeCaption(prefix: "IN" | "OUT", sku: string) {
  return `${prefix}-${sku.trim().toLocaleUpperCase("tr-TR")}`;
}

function BarcodePreview({ value }: { value: string }) {
  const encoded = `*${value}*`;
  let cursor = 8;
  const bars: { x: number; width: number }[] = [];
  for (const character of encoded) {
    const pattern = code39Patterns[character] ?? code39Patterns["-"];
    for (let index = 0; index < pattern.length; index += 1) {
      const width = pattern[index] === "w" ? 3 : 1;
      if (index % 2 === 0) bars.push({ x: cursor, width });
      cursor += width;
    }
    cursor += 1;
  }
  return <svg className="barcode-svg" viewBox={`0 0 ${cursor + 6} 50`} preserveAspectRatio="none" role="img" aria-label={`Code 39 barkod: ${value}`}>
    <rect width={cursor + 6} height="50" fill="white" />
    {bars.map((bar, index) => <rect key={index} x={bar.x} y="2" width={bar.width} height="46" fill="#151515" />)}
  </svg>;
}

export function BarcodeLabel({
  sku,
  productName,
  imageUrl,
}: {
  sku: string;
  productName: string;
  imageUrl?: string | null;
}) {
  const inbound = barcodeValue("IN", sku);
  const outbound = barcodeValue("OUT", sku);
  const inboundCaption = barcodeCaption("IN", sku);
  const outboundCaption = barcodeCaption("OUT", sku);
  return <div className={`print-label${imageUrl ? " print-label-with-image" : ""}`}>
    {imageUrl && <img className="print-product-image" src={imageUrl} alt="" />}
    <div className="print-barcode-section">
      <div className="barcode-heading-row"><span className="print-product-name" title={productName}>{productName || "Ürün adı"}</span><span className="heading-separator">-</span><strong>GİRİŞ</strong></div>
      <BarcodePreview value={inbound} />
      <code>{inboundCaption}</code>
    </div>
    <div className="print-section-divider" aria-hidden="true" />
    <div className="print-barcode-section"><div className="barcode-heading-row"><span className="print-product-name" title={productName}>{productName || "Ürün adı"}</span><span className="heading-separator">-</span><strong>ÇIKIŞ</strong></div><BarcodePreview value={outbound} /><code>{outboundCaption}</code></div>
  </div>;
}
