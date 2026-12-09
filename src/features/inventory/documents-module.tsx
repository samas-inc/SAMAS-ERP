"use client";

import { useEffect, useState } from "react";
import { FileText, Plus, Printer, Trash2 } from "lucide-react";
import Image from "next/image";

type DocumentTab = "labels" | "handover";
type LabelTemplate = "thanks" | "warning";
type HandoverTemplate = "petbot" | "robot";
type PartyKey = "sender" | "receiver";
type SignatureKey = "senderSignature" | "receiverSignature";

type PartyDetails = {
  company: string;
  contact: string;
  phone: string;
  address: string;
};

type SignatureDetails = {
  name: string;
  phone: string;
};

type ProductLine = {
  name: string;
  quantity: string;
};

type DeliveryStatus = {
  complete: boolean;
  intact: boolean;
  missing: boolean;
  damaged: boolean;
};

type HandoverDraft = {
  date: string;
  sender: PartyDetails;
  receiver: PartyDetails;
  products: ProductLine[];
  deliveryStatus: DeliveryStatus;
  notes: string;
  statement: string;
  senderSignature: SignatureDetails;
  receiverSignature: SignatureDetails;
};

const defaultStatement =
  "Yukarıda belirtilen ürünler, kayıt altına alınan miktar ve teslimat durumuna uygun olarak teslim edilmiş ve teslim alınmıştır. Varsa eksiklik ve hasarlar açıklamalar bölümünde belirtilmiştir. İşbu tutanak taraflarca imza altına alınmıştır.";

const deliveryStatusOptions: { key: keyof DeliveryStatus; label: string }[] = [
  { key: "complete", label: "Eksiksiz teslim" },
  { key: "intact", label: "Ambalaj sağlam" },
  { key: "missing", label: "Eksik ürün" },
  { key: "damaged", label: "Hasarlı ürün" },
];

function createHandoverDraft(template: HandoverTemplate): HandoverDraft {
  return {
    date: "",
    sender: {
      company: template === "robot" ? "Loona Türkiye" : "",
      contact: "",
      phone: "",
      address: "",
    },
    receiver: {
      company: template === "petbot" ? "Loona Türkiye" : "",
      contact: "",
      phone: "",
      address: "",
    },
    products: [{ name: "Loona Petbot", quantity: "" }],
    deliveryStatus: { complete: false, intact: false, missing: false, damaged: false },
    notes: "",
    statement: defaultStatement,
    senderSignature: { name: "", phone: "" },
    receiverSignature: { name: "", phone: "" },
  };
}

function localDateValue(date: Date) {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function sumProductQuantities(products: ProductLine[]) {
  const total = products.reduce((sum, product) => {
    const quantity = Number(product.quantity);
    return Number.isFinite(quantity) && quantity > 0 ? sum + quantity : sum;
  }, 0);

  return String(Number(total.toPrecision(12)));
}

function formatDocumentDate(value: string) {
  const [year, month, day] = value.split("-");
  return year && month && day ? `${day}.${month}.${year}` : "________________";
}

function printValue(value: string) {
  return value.trim() || "\u00a0";
}

function TextField({
  label,
  value,
  onChange,
  type = "text",
  min,
  step,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: "text" | "tel" | "date" | "number";
  min?: string;
  step?: string;
}) {
  return <label className="documents-field">
    <span>{label}</span>
    <input type={type} value={value} min={min} step={step} onChange={(event) => onChange(event.target.value)} />
  </label>;
}

function ThankYouLabel({ className = "" }: { className?: string }) {
  return <div className={`thank-you-label ${className}`}>
    <p className="thank-you-ornament">⋆⊱༻𖥸༺⊰⋆</p>
    <p>❤️ Bizi tercih ettiğiniz için teşekkür ederiz!</p>
    <p>Ürünümüzü güzel günlerde kullanmanızı dileriz. ❤️</p>
    <p>Memnuniyetinizi ve deneyiminizi yorum yaparak<br />bizimle paylaşırsanız çok mutlu oluruz. ★</p>
    <p className="thank-you-highlight">Değerli yorumlarınız bizim için çok kıymetli! ❀</p>
    <Image src="/document-assets/adornist-logo.png" alt="Adornist" width={286} height={58} loading="eager" unoptimized />
  </div>;
}

function WarningLabel({ className = "" }: { className?: string }) {
  return <div className={`warning-label ${className}`}>
    <h2>DİKKAT: LOONA&apos;YI KORUMAK İÇİN<br />ÖNEMLİ UYARI</h2>
    <ul>
      <li>Loona&apos;nın kulaklarını asla tam tur (360 derece) çevirmeyiniz.</li>
      <li>Kollarını elinizle zorlayarak hareket ettirmeyiniz.</li>
      <li>Eklem mekanizmaları hassas motorlara sahiptir; zorlama durumunda oluşacak hasarlar garanti kapsamı dışındadır.</li>
    </ul>
  </div>;
}

function PartyPrintBlock({ title, companyLabel, details }: { title: string; companyLabel: string; details: PartyDetails }) {
  return <section className="handover-print-party">
    <h2>{title}</h2>
    <p>{companyLabel} <span>{printValue(details.company)}</span></p>
    <p>Yetkili: <span>{printValue(details.contact)}</span></p>
    <p>Telefon: <span>{printValue(details.phone)}</span></p>
    <p>Adres: <span>{printValue(details.address)}</span></p>
  </section>;
}

export function DocumentsModule({ active }: { active: boolean }) {
  const [activeTab, setActiveTab] = useState<DocumentTab>("labels");
  const [labelTemplate, setLabelTemplate] = useState<LabelTemplate>("thanks");
  const [handoverTemplate, setHandoverTemplate] = useState<HandoverTemplate>("petbot");
  const [drafts, setDrafts] = useState<Record<HandoverTemplate, HandoverDraft>>({
    petbot: createHandoverDraft("petbot"),
    robot: createHandoverDraft("robot"),
  });
  const draft = drafts[handoverTemplate];
  const isPetbotTemplate = handoverTemplate === "petbot";
  const totalQuantity = sumProductQuantities(draft.products);

  useEffect(() => {
    const today = localDateValue(new Date());
    // Keep browser-local date generation after hydration to avoid timezone mismatches.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Initialize dates in the user's local timezone.
    setDrafts((current) => ({
      petbot: { ...current.petbot, date: current.petbot.date || today },
      robot: { ...current.robot, date: current.robot.date || today },
    }));
  }, []);

  useEffect(() => {
    const finishPrinting = () => document.body.classList.remove("document-printing");
    window.addEventListener("afterprint", finishPrinting);
    return () => {
      window.removeEventListener("afterprint", finishPrinting);
      document.body.classList.remove("document-printing");
    };
  }, []);

  function updateDraft(update: (current: HandoverDraft) => HandoverDraft) {
    setDrafts((current) => ({
      ...current,
      [handoverTemplate]: update(current[handoverTemplate]),
    }));
  }

  function updateParty(side: PartyKey, key: keyof PartyDetails, value: string) {
    updateDraft((current) => ({ ...current, [side]: { ...current[side], [key]: value } }));
  }

  function updateSignature(side: SignatureKey, key: keyof SignatureDetails, value: string) {
    updateDraft((current) => ({ ...current, [side]: { ...current[side], [key]: value } }));
  }

  function updateProduct(index: number, key: keyof ProductLine, value: string) {
    updateDraft((current) => ({
      ...current,
      products: current.products.map((product, productIndex) =>
        productIndex === index ? { ...product, [key]: value } : product,
      ),
    }));
  }

  function addProduct() {
    updateDraft((current) => ({
      ...current,
      products: [...current.products, { name: "Loona Petbot", quantity: "" }],
    }));
  }

  function removeProduct(index: number) {
    updateDraft((current) => ({
      ...current,
      products: current.products.length > 1
        ? current.products.filter((_, productIndex) => productIndex !== index)
        : current.products,
    }));
  }

  function updateDeliveryStatus(key: keyof DeliveryStatus, checked: boolean) {
    updateDraft((current) => ({
      ...current,
      deliveryStatus: { ...current.deliveryStatus, [key]: checked },
    }));
  }

  function printDocument() {
    document.body.classList.add("document-printing");
    window.requestAnimationFrame(() => window.print());
  }

  function renderPartyFields(side: PartyKey, title: string) {
    const party = draft[side];
    return <section className="handover-editor-card">
      <h3>{title}</h3>
      <div className="documents-field-grid">
        <TextField label={side === "sender" ? "Firma" : "Firma / Ad Soyad"} value={party.company} onChange={(value) => updateParty(side, "company", value)} />
        <TextField label="Yetkili" value={party.contact} onChange={(value) => updateParty(side, "contact", value)} />
        <TextField label="Telefon" type="tel" value={party.phone} onChange={(value) => updateParty(side, "phone", value)} />
        <TextField label="Adres" value={party.address} onChange={(value) => updateParty(side, "address", value)} />
      </div>
    </section>;
  }

  return <section className="documents-module" hidden={!active}>
    <div className="documents-screen">
      <div className="documents-mode-switch" role="group" aria-label="Belge türü">
        <button type="button" className={activeTab === "labels" ? "active" : ""} aria-pressed={activeTab === "labels"} onClick={() => setActiveTab("labels")}>
          <Printer size={15} /> Etiket basma
        </button>
        <button type="button" className={activeTab === "handover" ? "active" : ""} aria-pressed={activeTab === "handover"} onClick={() => setActiveTab("handover")}>
          <FileText size={15} /> Ürün teslim tutanağı
        </button>
      </div>

      {activeTab === "labels" ? <section className="documents-panel">
        <div className="documents-panel-heading">
          <div><h2>Etiket basma</h2><p>Termal yazıcıya uygun baskı önizlemesi</p></div>
        </div>
        <div className="documents-template-switch" role="group" aria-label="Etiket şablonu">
          <button type="button" className={labelTemplate === "thanks" ? "active" : ""} aria-pressed={labelTemplate === "thanks"} onClick={() => setLabelTemplate("thanks")}>Teşekkür etiketi</button>
          <button type="button" className={labelTemplate === "warning" ? "active" : ""} aria-pressed={labelTemplate === "warning"} onClick={() => setLabelTemplate("warning")}>Loona uyarı etiketi</button>
        </div>
        <div className="documents-label-workspace">
          <div className="documents-preview-stage" aria-label="Etiket önizlemesi">
            {labelTemplate === "thanks"
              ? <ThankYouLabel className="thank-you-label-preview" />
              : <WarningLabel className="warning-label-preview" />}
          </div>
          <aside className="documents-print-info">
            <p>{labelTemplate === "thanks" ? "Ölçü: 148 × 80 mm" : "Ölçü: yaklaşık 166 × 95 mm"}</p>
            <button type="button" className="primary-button" onClick={printDocument}><Printer size={15} /> Yazdır</button>
          </aside>
        </div>
      </section> : <section className="documents-panel">
        <div className="documents-panel-heading">
          <div><h2>Ürün teslim tutanağı</h2><p>Şablonu seçin, alanları düzenleyin ve yazdırın.</p></div>
          <button type="button" className="primary-button" onClick={printDocument}><Printer size={15} /> Yazdır</button>
        </div>
        <div className="documents-template-switch" role="group" aria-label="Tutanak şablonu">
          <button type="button" className={handoverTemplate === "petbot" ? "active" : ""} aria-pressed={handoverTemplate === "petbot"} onClick={() => setHandoverTemplate("petbot")}>Loona Giriş Tutanağı</button>
          <button type="button" className={handoverTemplate === "robot" ? "active" : ""} aria-pressed={handoverTemplate === "robot"} onClick={() => setHandoverTemplate("robot")}>Loona Çıkış Tutanağı</button>
        </div>
        <div className="handover-editor">
          <section className="handover-editor-card">
            <h3>Tutanak bilgileri</h3>
            <div className="documents-field-grid">
              <TextField label="Tarih" type="date" value={draft.date} onChange={(value) => updateDraft((current) => ({ ...current, date: value }))} />
            </div>
          </section>
          <div className="handover-parties-editor">
            {renderPartyFields("sender", "Teslim eden firma")}
            {renderPartyFields("receiver", "Teslim alan firma / müşteri")}
          </div>
          <section className="handover-editor-card">
            <h3>Teslim edilen ürünler</h3>
            <div className="handover-products-editor">
              {draft.products.map((product, index) => <div className="handover-product-edit-row" key={index}>
                <TextField label="Ürün adı" value={product.name} onChange={(value) => updateProduct(index, "name", value)} />
                <TextField label="Miktar" type="number" min="0" step="any" value={product.quantity} onChange={(value) => updateProduct(index, "quantity", value)} />
                <button type="button" className="handover-product-remove" aria-label={`Ürün satırı ${index + 1} sil`} disabled={draft.products.length === 1} onClick={() => removeProduct(index)}><Trash2 size={14} /></button>
              </div>)}
              <button type="button" className="text-button handover-add-product" onClick={addProduct}><Plus size={14} /> Ürün satırı ekle</button>
              <label className="documents-field"><span>Toplam miktar</span><input type="number" value={totalQuantity} readOnly aria-readonly="true" /></label>
            </div>
          </section>
          {isPetbotTemplate && <section className="handover-editor-card">
            <h3>Teslimat durumu</h3>
            <div className="handover-status-options">{deliveryStatusOptions.map(({ key, label }) => <label key={key}><input type="checkbox" checked={draft.deliveryStatus[key]} onChange={(event) => updateDeliveryStatus(key, event.target.checked)} /><span>{label}</span></label>)}</div>
          </section>}
          <section className="handover-editor-card">
            <h3>Açıklamalar ve tutanak metni</h3>
            <label className="documents-field"><span>Açıklama</span><textarea rows={3} value={draft.notes} onChange={(event) => updateDraft((current) => ({ ...current, notes: event.target.value }))} /></label>
            <label className="documents-field"><span>Teslim beyanı</span><textarea rows={3} value={draft.statement} onChange={(event) => updateDraft((current) => ({ ...current, statement: event.target.value }))} /></label>
          </section>
          <div className="handover-parties-editor">
            <section className="handover-editor-card">
              <h3>Teslim eden imza bilgileri</h3>
              <div className="documents-field-grid">
                <TextField label="Adı Soyadı" value={draft.senderSignature.name} onChange={(value) => updateSignature("senderSignature", "name", value)} />
                <TextField label="Telefon" type="tel" value={draft.senderSignature.phone} onChange={(value) => updateSignature("senderSignature", "phone", value)} />
              </div>
            </section>
            <section className="handover-editor-card">
              <h3>Teslim alan imza bilgileri</h3>
              <div className="documents-field-grid">
                <TextField label="Adı Soyadı" value={draft.receiverSignature.name} onChange={(value) => updateSignature("receiverSignature", "name", value)} />
                <TextField label="Telefon" type="tel" value={draft.receiverSignature.phone} onChange={(value) => updateSignature("receiverSignature", "phone", value)} />
              </div>
            </section>
          </div>
          <div className="documents-print-footer">
            <p>Değişiklikler bu oturumda saklanır; yazdırma önizlemesinde form alanları yerine belge görünür.</p>
            <button type="button" className="primary-button" onClick={printDocument}><Printer size={15} /> Yazdırma önizlemesi</button>
          </div>
        </div>
      </section>}
    </div>

    {activeTab === "labels" ? <div
      className="documents-print-sheet"
      data-page={labelTemplate === "thanks" ? "thank-you" : "warning"}
    >
      {labelTemplate === "thanks" ? <ThankYouLabel className="thank-you-label-print" /> : <WarningLabel className="warning-label-print" />}
    </div> : <div className="documents-print-sheet handover-print-sheet" data-page="handover">
      <header className="handover-print-header">
        <Image src="/document-assets/loona-logo.png" alt="Loona" width={238} height={85} loading="eager" unoptimized />
        <div><h1>ÜRÜN TESLİM TUTANAĞI</h1><p>Tarih: <strong>{formatDocumentDate(draft.date)}</strong></p></div>
      </header>
      <section className="handover-print-section">
        <h2>TESLİM EDEN / TESLİM ALAN BİLGİLERİ</h2>
        <div className="handover-print-parties">
          <PartyPrintBlock title="TESLİM EDEN FİRMA" companyLabel="Firma:" details={draft.sender} />
          <PartyPrintBlock title="TESLİM ALAN FİRMA / MÜŞTERİ" companyLabel="Firma / Ad Soyad:" details={draft.receiver} />
        </div>
      </section>
      <section className="handover-print-section">
        <h2>TESLİM EDİLEN ÜRÜNLER</h2>
        <table className={`handover-print-products${isPetbotTemplate ? " has-number-column" : ""}`}>
          <thead><tr>{isPetbotTemplate && <th>No</th>}<th>Ürün Adı</th><th>Miktar</th></tr></thead>
          <tbody>{draft.products.map((product, index) => <tr key={index}>{isPetbotTemplate && <td>{index + 1}</td>}<td>{printValue(product.name)}</td><td>{printValue(product.quantity)}</td></tr>)}
            <tr className="handover-print-total"><td colSpan={isPetbotTemplate ? 2 : 1}>Toplam</td><td>{printValue(totalQuantity)}</td></tr>
          </tbody>
        </table>
      </section>
      {isPetbotTemplate && <section className="handover-print-section">
        <h2>TESLİMAT DURUMU</h2>
        <div className="handover-print-status">{deliveryStatusOptions.map(({ key, label }) => <span key={key}>{draft.deliveryStatus[key] ? "☑" : "☐"} {label}</span>)}</div>
      </section>}
      <section className="handover-print-section">
        <h2>AÇIKLAMALAR</h2>
        <div className="handover-print-notes">{draft.notes.trim() || "\u00a0"}</div>
      </section>
      <p className="handover-print-statement">{printValue(draft.statement)}</p>
      <div className="handover-print-signatures">
        <section><h2>TESLİM EDEN</h2><p>Adı Soyadı: <span>{printValue(draft.senderSignature.name)}</span></p><p>Telefon Nu: <span>{printValue(draft.senderSignature.phone)}</span></p><div>Kaşe / İmza</div></section>
        <section><h2>TESLİM ALAN</h2><p>Adı Soyadı: <span>{printValue(draft.receiverSignature.name)}</span></p><p>Telefon Nu: <span>{printValue(draft.receiverSignature.phone)}</span></p><div>Kaşe / İmza</div></section>
      </div>
    </div>}
  </section>;
}
