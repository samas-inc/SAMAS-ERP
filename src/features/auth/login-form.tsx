"use client";

import Image from "next/image";
import { FormEvent, useState } from "react";
import { KeyRound, LoaderCircle, UserRound } from "lucide-react";

export default function LoginForm() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setIsSubmitting(true);

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
        cache: "no-store",
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(result.error ?? "Giriş yapılamadı.");
        return;
      }
      window.location.replace("/");
    } catch {
      setError("Bağlantı kurulamadı. Yeniden deneyin.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="login-screen">
      <section className="login-card" aria-labelledby="login-title">
        <div className="login-brand">
          <Image
            src="/yildizsamas.png"
            alt="SAMAS"
            width={3670}
            height={1239}
            priority
          />
        </div>
        <div className="login-heading">
          <span className="login-icon"><KeyRound size={19} /></span>
          <div>
            <h1 id="login-title">Panele giriş</h1>
            <p>Kullanıcı bilgilerinle devam et</p>
          </div>
        </div>
        <form className="login-form" onSubmit={submit}>
          <label className="login-field">
            <span>Kullanıcı adı</span>
            <span className="login-input-wrap">
              <UserRound size={16} aria-hidden="true" />
              <input
                autoComplete="username"
                autoCapitalize="none"
                required
                maxLength={100}
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                placeholder="Kullanıcı adın"
              />
            </span>
          </label>
          <label className="login-field">
            <span>Şifre</span>
            <span className="login-input-wrap">
              <KeyRound size={16} aria-hidden="true" />
              <input
                autoComplete="current-password"
                required
                maxLength={256}
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="Şifren"
              />
            </span>
          </label>
          {error && <p className="login-error" role="alert">{error}</p>}
          <button className="login-submit" type="submit" disabled={isSubmitting}>
            {isSubmitting ? <LoaderCircle size={17} className="login-spinner" /> : null}
            {isSubmitting ? "Giriş yapılıyor" : "Giriş yap"}
          </button>
        </form>
      </section>
      <span className="login-footer">SAMAS ERP</span>
    </main>
  );
}
