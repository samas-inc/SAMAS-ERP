"use client";

import { Download, Smartphone } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

function subscribeToInstalledState(onChange: () => void) {
  const displayMode = window.matchMedia("(display-mode: standalone)");
  displayMode.addEventListener("change", onChange);
  window.addEventListener("appinstalled", onChange);

  return () => {
    displayMode.removeEventListener("change", onChange);
    window.removeEventListener("appinstalled", onChange);
  };
}

function getInstalledSnapshot() {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function getIosSnapshot() {
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

function subscribeToNothing() {
  return () => {};
}

export function InstallAppButton() {
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);
  const [showIosSteps, setShowIosSteps] = useState(false);
  const isInstalled = useSyncExternalStore(
    subscribeToInstalledState,
    getInstalledSnapshot,
    () => false,
  );
  const isIos = useSyncExternalStore(subscribeToNothing, getIosSnapshot, () => false);

  useEffect(() => {
    function handleBeforeInstall(event: Event) {
      event.preventDefault();
      setInstallPrompt(event as InstallPromptEvent);
    }

    window.addEventListener("beforeinstallprompt", handleBeforeInstall);

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
    };
  }, []);

  if (isInstalled || (!installPrompt && !isIos)) return null;

  async function installApp() {
    if (!installPrompt) {
      setShowIosSteps((shown) => !shown);
      return;
    }

    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === "accepted") setInstallPrompt(null);
  }

  return (
    <div className="pwa-install-wrap">
      <button
        className="pwa-install-button"
        type="button"
        onClick={installApp}
        aria-expanded={showIosSteps}
        aria-label="Samas ERP uygulamasını yükle"
        title="Uygulamayı yükle"
      >
        {isIos ? <Smartphone size={17} /> : <Download size={17} />}
        <span className="pwa-install-label">Uygulamayı yükle</span>
      </button>
      {showIosSteps && (
        <p className="pwa-install-help">
          Safari’de Paylaş’a, ardından Ana Ekrana Ekle’ye dokun.
        </p>
      )}
    </div>
  );
}
