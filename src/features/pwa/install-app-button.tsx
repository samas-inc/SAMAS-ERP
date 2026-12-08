"use client";

import { Download, Smartphone } from "lucide-react";
import { useEffect, useState } from "react";

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

export function InstallAppButton() {
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);
  const [isIos, setIsIos] = useState(false);
  const [isInstalled, setIsInstalled] = useState(false);
  const [showIosSteps, setShowIosSteps] = useState(false);

  useEffect(() => {
    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    const ios =
      /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

    setIsInstalled(isStandalone);
    setIsIos(ios);

    function handleBeforeInstall(event: Event) {
      event.preventDefault();
      setInstallPrompt(event as InstallPromptEvent);
    }

    function handleAppInstalled() {
      setIsInstalled(true);
      setInstallPrompt(null);
      setShowIosSteps(false);
    }

    window.addEventListener("beforeinstallprompt", handleBeforeInstall);
    window.addEventListener("appinstalled", handleAppInstalled);

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
      window.removeEventListener("appinstalled", handleAppInstalled);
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
