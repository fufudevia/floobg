"use client";

import { useState, useEffect, useCallback } from "react";
import { Copy, Check, Trash2, Plus, Key, RefreshCw } from "lucide-react";

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

interface ApiKey {
  key: string;
  key_preview: string;
  name: string;
  created_at: string;
  last_used: string | null;
  call_count: number;
}

export function ApiKeyManager() {
  const [keys, setKeys]               = useState<ApiKey[]>([]);
  const [loading, setLoading]         = useState(false);
  const [newName, setNewName]         = useState("");
  const [creating, setCreating]       = useState(false);
  const [justCreated, setJustCreated] = useState<ApiKey | null>(null);
  const [copiedKey, setCopiedKey]     = useState<string | null>(null);
  const [revoking, setRevoking]       = useState<string | null>(null);

  const fetchKeys = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API}/api-keys`);
      if (res.ok) setKeys(await res.json());
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchKeys(); }, [fetchKeys]);

  const generateKey = async () => {
    if (!newName.trim()) return;
    setCreating(true);
    try {
      const res = await fetch(`${API}/api-keys/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newName.trim() }),
      });
      if (res.ok) {
        const created: ApiKey = await res.json();
        setJustCreated(created);
        setNewName("");
        fetchKeys();
      }
    } finally {
      setCreating(false);
    }
  };

  const revokeKey = async (key: string) => {
    setRevoking(key);
    try {
      await fetch(`${API}/api-keys/${encodeURIComponent(key)}`, { method: "DELETE" });
      if (justCreated?.key === key) setJustCreated(null);
      fetchKeys();
    } finally {
      setRevoking(null);
    }
  };

  const copy = async (text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedKey(text);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const formatDate = (iso: string) =>
    new Date(iso).toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" });

  return (
    <div className="flex flex-col gap-6">

      {/* ── Générer une clé ── */}
      <div className="flex flex-col gap-3">
        <p className="text-xs font-semibold uppercase tracking-widest" style={{ color: "var(--text-subtle)" }}>
          Nouvelle clé
        </p>
        <div className="flex gap-2">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && generateKey()}
            placeholder="Nom de l'intégration (ex : Mon plugin Figma)"
            className="flex-1 px-3 py-2.5 rounded-xl text-sm"
            style={{
              background: "var(--surface-raised)",
              border: "1px solid var(--btn-border)",
              color: "var(--text)",
              outline: "none",
            }}
          />
          <button
            onClick={generateKey}
            disabled={creating || !newName.trim()}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold shrink-0"
            style={{
              background: creating || !newName.trim() ? "var(--surface-raised)" : "var(--primary)",
              color: creating || !newName.trim() ? "var(--text-subtle)" : "#fff",
              cursor: creating || !newName.trim() ? "not-allowed" : "pointer",
              transition: "all var(--duration-fast)",
            }}
          >
            {creating
              ? <RefreshCw size={13} style={{ animation: "spin 0.8s linear infinite" }} />
              : <Plus size={13} />}
            Générer
          </button>
        </div>
      </div>

      {/* ── Clé créée — banner à copier ── */}
      {justCreated && (
        <div
          className="flex flex-col gap-2 p-4 rounded-xl animate-fade-in"
          style={{ background: "rgba(16,185,129,0.08)", border: "1.5px solid var(--success)" }}
        >
          <p className="text-sm font-semibold" style={{ color: "var(--success)" }}>
            ✓ Clé créée — copiez-la maintenant, elle ne sera plus affichée en entier
          </p>
          <div className="flex items-center gap-2">
            <code
              className="flex-1 text-xs font-mono px-3 py-2 rounded-lg overflow-auto"
              style={{ background: "var(--surface-raised)", color: "var(--text)", border: "1px solid var(--btn-border)" }}
            >
              {justCreated.key}
            </code>
            <button
              onClick={() => copy(justCreated.key)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold shrink-0"
              style={{
                background: copiedKey === justCreated.key ? "var(--success)" : "var(--primary)",
                color: "#fff", cursor: "pointer",
              }}
            >
              {copiedKey === justCreated.key ? <Check size={12} /> : <Copy size={12} />}
              {copiedKey === justCreated.key ? "Copié !" : "Copier"}
            </button>
          </div>
          <button
            onClick={() => setJustCreated(null)}
            className="text-xs self-end"
            style={{ color: "var(--text-subtle)", cursor: "pointer", background: "none", border: "none" }}
          >
            Fermer
          </button>
        </div>
      )}

      {/* ── Liste des clés ── */}
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <p className="text-xs font-semibold uppercase tracking-widest" style={{ color: "var(--text-subtle)" }}>
            Clés actives {keys.length > 0 && `(${keys.length})`}
          </p>
          <button
            onClick={fetchKeys}
            title="Rafraîchir"
            style={{ color: "var(--text-subtle)", cursor: "pointer", background: "none", border: "none" }}
          >
            <RefreshCw size={12} style={{ animation: loading ? "spin 1s linear infinite" : "none" }} />
          </button>
        </div>

        {keys.length === 0 ? (
          <div
            className="flex flex-col items-center justify-center py-10 rounded-xl gap-3"
            style={{ border: "1px dashed var(--btn-border)" }}
          >
            <Key size={22} style={{ color: "var(--text-subtle)" }} />
            <p className="text-sm" style={{ color: "var(--text-subtle)" }}>Aucune clé API active</p>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {keys.map((k) => (
              <div
                key={k.key}
                className="flex items-center gap-3 px-4 py-3 rounded-xl"
                style={{ background: "var(--surface-raised)", border: "1px solid var(--btn-border)" }}
              >
                <div
                  className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                  style={{ background: "var(--primary-subtle)" }}
                >
                  <Key size={14} style={{ color: "var(--primary-light)" }} />
                </div>
                <div className="flex flex-col leading-tight flex-1 min-w-0">
                  <span className="text-sm font-medium truncate" style={{ color: "var(--text)" }}>{k.name}</span>
                  <span className="text-xs font-mono" style={{ color: "var(--text-subtle)" }}>
                    {k.key_preview} · {k.call_count} appel{k.call_count !== 1 ? "s" : ""} · créée le {formatDate(k.created_at)}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    onClick={() => copy(k.key)}
                    title="Copier la clé"
                    className="w-7 h-7 flex items-center justify-center rounded-lg"
                    style={{
                      color: copiedKey === k.key ? "var(--success)" : "var(--text-subtle)",
                      cursor: "pointer",
                      border: "1px solid var(--btn-border)",
                      background: "var(--surface)",
                    }}
                  >
                    {copiedKey === k.key ? <Check size={12} /> : <Copy size={12} />}
                  </button>
                  <button
                    onClick={() => revokeKey(k.key)}
                    disabled={revoking === k.key}
                    title="Révoquer cette clé"
                    className="w-7 h-7 flex items-center justify-center rounded-lg"
                    style={{
                      color: revoking === k.key ? "var(--text-subtle)" : "var(--error)",
                      cursor: revoking === k.key ? "not-allowed" : "pointer",
                      border: "1px solid var(--btn-border)",
                      background: "var(--surface)",
                    }}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ── Exemples d'utilisation ── */}
      <div className="flex flex-col gap-3">
        <p className="text-xs font-semibold uppercase tracking-widest" style={{ color: "var(--text-subtle)" }}>
          Exemples d&apos;utilisation
        </p>

        {[
          {
            label: "cURL — Soumettre un job",
            code: `curl -X POST ${API}/v1/process \\\n  -H "X-API-Key: <votre_clé>" \\\n  -F "image=@photo.jpg" \\\n  -F "model=birefnet-general"`,
          },
          {
            label: "cURL — Récupérer le résultat",
            code: `curl ${API}/v1/jobs/<job_id> \\\n  -H "X-API-Key: <votre_clé>"`,
          },
          {
            label: "cURL — Upscale ×4",
            code: `curl -X POST ${API}/v1/upscale \\\n  -H "X-API-Key: <votre_clé>" \\\n  -F "image=@result.png" \\\n  -F "scale=4"`,
          },
        ].map((ex) => (
          <div key={ex.label} className="rounded-xl overflow-hidden" style={{ border: "1px solid var(--btn-border)" }}>
            <div
              className="px-4 py-2 text-xs font-medium"
              style={{ background: "var(--surface-raised)", borderBottom: "1px solid var(--btn-border)", color: "var(--text-muted)" }}
            >
              {ex.label}
            </div>
            <pre
              className="p-4 text-xs overflow-auto"
              style={{ background: "var(--surface)", color: "var(--text-muted)", margin: 0, lineHeight: 1.6 }}
            >
              {ex.code}
            </pre>
          </div>
        ))}
      </div>
    </div>
  );
}
