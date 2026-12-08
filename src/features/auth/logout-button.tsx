"use client";

import { LogOut } from "lucide-react";
import { useState } from "react";

export function LogoutButton() {
  const [isSigningOut, setIsSigningOut] = useState(false);

  async function signOut() {
    setIsSigningOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST", cache: "no-store" });
    } finally {
      window.location.replace("/login");
    }
  }

  return (
    <button
      className="logout-button"
      type="button"
      onClick={signOut}
      disabled={isSigningOut}
      aria-label="Oturumu kapat"
      title="Oturumu kapat"
    >
      <LogOut size={17} />
      <span className="logout-label">Oturumu kapat</span>
    </button>
  );
}
