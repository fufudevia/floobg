"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { Sparkles, ArrowLeft, Code2, Moon, Sun, BookOpen } from "lucide-react";
import { ApiKeyManager } from "@/components/ApiKeyManager";

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

const ENDPOINTS = [
  { method: "POST", path: "/v1/process",       desc: "Soumettre un job de suppression de fond" },
  { method: "POST", path: "/v1/upscale",        desc: "Upscale Real-ESRGAN ×2 ou ×4" },
  { method: "GET",  path: "/v1/jobs/{job_id}",  desc: "Statut + image_b64 du résultat" },
];

export default function DeveloperPage() {
  const [theme, setTheme] = useState<"dark" | "light">("dark");

  useEffect(() => {
    const saved = localStorage.getItem("floobg-theme") as "dark" | "light" | null;
    const initial = saved ?? "dark";
    setTheme(initial);
    document.documentElement.setAttribute("data-theme", initial);
  }, []);

  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    localStorage.setItem("floobg-theme", next);
    document.documentElement.setAttribute("data-theme", next);
  };

  return (
    <div className="min-h-dvh flex flex-col" style={{ background: "var(--bg)", color: "var(--text)" }}>

      {/* ── Header ── */}
      <header
        className="sticky top-0 z-40 flex items-center justify-between px-5 sm:px-8 py-3"
        style={{
          background: "var(--header-bg)",
          backdropFilter: "blur(20px)",
          borderBottom: "1px solid var(--surface-border)",
        }}
      >
        <div className="flex items-center gap-3">
          <div
            className="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0"
            style={{ background: "linear-gradient(135deg, var(--primary) 0%, #a855f7 100%)" }}
          >
            <Sparkles size={20} color="#fff" />
          </div>
          <div className="flex flex-col leading-tight">
            <span className="font-bold text-xl sm:text-2xl tracking-tight" style={{ color: "var(--text)" }}>FlooBG</span>
            <span className="text-sm hidden sm:block" style={{ color: "var(--text-subtle)" }}>API Développeur</span>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={toggleTheme}
            className="w-9 h-9 rounded-xl flex items-center justify-center"
            title={theme === "dark" ? "Passer en mode clair" : "Passer en mode sombre"}
            style={{
              background: "var(--surface-raised)",
              border: "1px solid var(--surface-border)",
              color: "var(--text-muted)",
              transition: "all var(--duration-fast) var(--ease-out)",
            }}
            onMouseEnter={(e) => { e.currentTarget.style.borderColor = "var(--primary-light)"; e.currentTarget.style.color = "var(--primary-light)"; }}
            onMouseLeave={(e) => { e.currentTarget.style.borderColor = "var(--surface-border)"; e.currentTarget.style.color = "var(--text-muted)"; }}
          >
            {theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}
          </button>
          <Link
            href="/"
            className="flex items-center gap-2 px-3 py-2 rounded-xl text-sm font-medium"
            style={{
              background: "var(--surface-raised)",
              border: "1px solid var(--btn-border)",
              color: "var(--text-muted)",
              transition: "all var(--duration-fast)",
            }}
          >
            <ArrowLeft size={14} />
            <span className="hidden sm:block">Retour à l&apos;app</span>
          </Link>
        </div>
      </header>

      {/* ── Main ── */}
      <main className="flex-1 max-w-3xl mx-auto w-full px-4 sm:px-6 py-10 sm:py-14">
        <div className="flex flex-col gap-8">

          {/* Hero */}
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-3">
              <div
                className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                style={{ background: "var(--primary-subtle)" }}
              >
                <Code2 size={18} style={{ color: "var(--primary-light)" }} />
              </div>
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight" style={{ color: "var(--text)" }}>
                API Développeur
              </h1>
            </div>
            <p className="text-sm sm:text-base leading-relaxed" style={{ color: "var(--text-muted)" }}>
              Intégrez FlooBG dans vos outils, plugins et workflows automatisés.
              Générez une clé API et accédez aux mêmes traitements que l&apos;interface via des endpoints REST sécurisés.
            </p>
          </div>

          {/* Carte — clés API */}
          <div
            className="rounded-2xl p-5 sm:p-6"
            style={{ background: "var(--surface)", border: "1px solid var(--surface-border)" }}
          >
            <div className="flex items-center gap-2.5 mb-5">
              <div
                className="w-6 h-6 rounded-lg flex items-center justify-center text-xs font-bold shrink-0"
                style={{ background: "var(--primary-subtle)", color: "var(--primary-light)" }}
              >
                1
              </div>
              <p className="text-sm font-semibold" style={{ color: "var(--text)" }}>Gérer les clés API</p>
            </div>
            <ApiKeyManager />
          </div>

          {/* Carte — documentation Swagger */}
          <div
            className="rounded-2xl p-5 sm:p-6 flex items-center justify-between gap-4 flex-wrap"
            style={{ background: "var(--surface)", border: "1px solid var(--surface-border)" }}
          >
            <div className="flex items-center gap-3">
              <div
                className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                style={{ background: "var(--primary-subtle)" }}
              >
                <BookOpen size={18} style={{ color: "var(--primary-light)" }} />
              </div>
              <div>
                <p className="text-sm font-semibold" style={{ color: "var(--text)" }}>Documentation interactive</p>
                <p className="text-xs mt-0.5" style={{ color: "var(--text-subtle)" }}>Swagger UI — testez tous les endpoints directement dans le navigateur</p>
              </div>
            </div>
            <Link
              href="/backend/docs"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold shrink-0"
              style={{
                background: "linear-gradient(135deg, var(--primary) 0%, #8b5cf6 100%)",
                color: "#fff",
                boxShadow: "0 4px 20px var(--primary-glow)",
                transition: "opacity var(--duration-fast)",
              }}
              onMouseEnter={(e) => (e.currentTarget.style.opacity = "0.85")}
              onMouseLeave={(e) => (e.currentTarget.style.opacity = "1")}
            >
              <BookOpen size={14} />
              Ouvrir Swagger UI
            </Link>
          </div>

          {/* Carte — endpoints */}
          <div
            className="rounded-2xl p-5 sm:p-6"
            style={{ background: "var(--surface)", border: "1px solid var(--surface-border)" }}
          >
            <div className="flex items-center gap-2.5 mb-5">
              <div
                className="w-6 h-6 rounded-lg flex items-center justify-center text-xs font-bold shrink-0"
                style={{ background: "var(--primary-subtle)", color: "var(--primary-light)" }}
              >
                2
              </div>
              <p className="text-sm font-semibold" style={{ color: "var(--text)" }}>Endpoints disponibles</p>
            </div>

            <div className="flex flex-col gap-2">
              {ENDPOINTS.map((ep) => (
                <div
                  key={ep.path}
                  className="flex items-center gap-3 px-4 py-3 rounded-xl"
                  style={{ background: "var(--surface-raised)", border: "1px solid var(--btn-border)" }}
                >
                  <span
                    className="text-xs font-bold font-mono px-2 py-0.5 rounded-md shrink-0"
                    style={{
                      background: ep.method === "POST" ? "rgba(124,58,237,0.15)" : "rgba(16,185,129,0.12)",
                      color: ep.method === "POST" ? "var(--primary-light)" : "var(--success)",
                    }}
                  >
                    {ep.method}
                  </span>
                  <code className="text-xs font-mono flex-1 min-w-0 truncate" style={{ color: "var(--text)" }}>
                    {API}{ep.path}
                  </code>
                  <span className="text-xs hidden sm:block shrink-0" style={{ color: "var(--text-subtle)" }}>
                    {ep.desc}
                  </span>
                </div>
              ))}
            </div>

            <div className="mt-4 p-3 rounded-xl text-xs leading-relaxed" style={{ background: "var(--surface-raised)", color: "var(--text-subtle)", border: "1px solid var(--btn-border)" }}>
              Tous les endpoints <code>/v1/</code> nécessitent le header <code>X-API-Key: &lt;votre_clé&gt;</code>.
              Les réponses suivent le même format que les endpoints UI — utilisez <code>/v1/jobs/&#123;id&#125;</code> pour poller le résultat.
            </div>
          </div>

        </div>
      </main>

      {/* ── Footer minimal ── */}
      <footer style={{ borderTop: "1px solid var(--surface-border)", padding: "16px 24px" }}>
        <p className="text-xs text-center" style={{ color: "var(--text-subtle)" }}>
          © 2026 FlooBG · Pipeline IA 10 passes · Service opérationnel
        </p>
      </footer>
    </div>
  );
}
