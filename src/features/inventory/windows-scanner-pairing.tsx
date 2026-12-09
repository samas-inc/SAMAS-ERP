"use client";

import { useCallback, useState } from "react";
import { createScannerPairing, getScannerDevices, revokeScannerDevice, ScannerDevice, ScannerPairing } from "./inventory-service";

function getPairingCommand(pairing: ScannerPairing) {
  return `powershell -NoProfile -ExecutionPolicy Bypass -File "$HOME\\Downloads\\samas-erp-scanner.ps1" -ApiUrl "${pairing.apiUrl}" -PairingCode "${pairing.code}"`;
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Okuyucu ayarları yüklenemedi.";
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("tr-TR", { dateStyle: "short", timeStyle: "short" }).format(new Date(value));
}

export function WindowsScannerPairing() {
  const [isOpen, setIsOpen] = useState(false);
  const [isPairing, setIsPairing] = useState(false);
  const [pairing, setPairing] = useState<ScannerPairing | null>(null);
  const [devices, setDevices] = useState<ScannerDevice[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const refreshDevices = useCallback(async () => {
    try {
      setDevices(await getScannerDevices());
      setError("");
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    }
  }, []);

  async function createPairing() {
    setIsPairing(true);
    setPairing(null);
    setError("");
    setNotice("");
    try {
      setPairing(await createScannerPairing());
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setIsPairing(false);
    }
  }

  async function copyCommand() {
    if (!pairing) return;
    try {
      await navigator.clipboard.writeText(getPairingCommand(pairing));
      setNotice("PowerShell komutu panoya kopyalandı.");
      setError("");
    } catch (copyError) {
      setError(`Komut kopyalanamadı: ${getErrorMessage(copyError)}`);
    }
  }

  async function removeDevice(device: ScannerDevice) {
    if (!window.confirm(`${device.name} okuyucusunun sunucu erişimi iptal edilsin mi?`)) return;
    try {
      await revokeScannerDevice(device.id);
      setDevices((current) => current.filter((item) => item.id !== device.id));
      setNotice(`${device.name} okuyucusunun erişimi iptal edildi.`);
      setError("");
    } catch (revokeError) {
      setError(getErrorMessage(revokeError));
    }
  }

  function togglePanel() {
    const opening = !isOpen;
    setIsOpen(opening);
    setNotice("");
    setError("");
    if (opening) void refreshDevices();
  }

  return <div className="windows-scanner-control">
    <button type="button" className="windows-scanner-button" onClick={togglePanel} aria-expanded={isOpen}>
      <span className="windows-scanner-indicator" aria-hidden="true" />
      Windows COM okuyucu
    </button>
    {isOpen && <section className="windows-scanner-panel" aria-label="Windows COM okuyucu ayarları">
      <div className="windows-scanner-panel-heading">
        <div><h3>Windows COM okuyucu</h3><p>Tarayıcı arka plandayken de okuma için PowerShell yardımcısı.</p></div>
        <button type="button" className="text-button" onClick={() => setIsOpen(false)}>Kapat</button>
      </div>
      <a className="windows-scanner-download" href="/samas-erp-scanner.ps1" download="samas-erp-scanner.ps1">PowerShell yardımcısını İndirilenler klasörüne indir</a>
      <button type="button" className="secondary-button windows-scanner-pair-button" onClick={() => void createPairing()} disabled={isPairing}>
        {isPairing ? "Kod hazırlanıyor..." : "Yeni eşleştirme kodu oluştur"}
      </button>
      {pairing && <div className="windows-scanner-pairing-code">
        <p>Kodu 10 dakika içinde bir kez kullanın. Dosyayı indirdikten sonra bu komutu PowerShell’e yapıştırın:</p>
        <code>{getPairingCommand(pairing)}</code>
        <button type="button" className="primary-button" onClick={() => void copyCommand()}>Komutu kopyala</button>
      </div>}
      {devices.length > 0 && <div className="windows-scanner-devices">
        <div className="windows-scanner-devices-heading"><strong>Eşleştirilmiş okuyucular</strong><button type="button" className="text-button" onClick={() => void refreshDevices()}>Yenile</button></div>
        <ul>{devices.map((device) => <li key={device.id}>
          <span><strong>{device.name}</strong><small>{device.lastUsedAt ? `Son okuma: ${formatDate(device.lastUsedAt)}` : `Eşleştirildi: ${formatDate(device.createdAt)}`}</small></span>
          <button type="button" className="text-button windows-scanner-revoke" onClick={() => void removeDevice(device)}>İptal et</button>
        </li>)}</ul>
      </div>}
      {notice && <p className="windows-scanner-notice" role="status">{notice}</p>}
      {error && <p className="windows-scanner-error" role="alert">{error}</p>}
      <p className="windows-scanner-footnote">Yardımcı çalışırken PowerShell penceresini açık veya küçültülmüş bırakın. Okuyucu yetkisini bu listeden iptal edebilirsiniz.</p>
    </section>}
  </div>;
}
