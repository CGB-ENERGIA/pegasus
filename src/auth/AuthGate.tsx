import { createContext, useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import "./auth.css";

interface AuthInfo {
  /** O servidor exige login? */
  required: boolean;
  logout: () => Promise<void>;
}

export const AuthContext = createContext<AuthInfo>({ required: false, logout: async () => undefined });

type Phase = "checking" | "login" | "ok";

function requestUrl(input: RequestInfo | URL) {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.pathname;
  return input.url;
}

/** Pede a senha antes de mostrar o sistema; volta para o login se a sessão vencer. */
export function AuthGate({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<Phase>("checking");
  const [required, setRequired] = useState(false);
  const [configured, setConfigured] = useState(true);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement | null>(null);

  // Qualquer resposta 401 da API (sessão vencida) devolve o usuário ao login.
  useEffect(() => {
    const original = window.fetch;
    const guarded = async (...args: Parameters<typeof fetch>) => {
      const response = await original(...args);
      const url = requestUrl(args[0]);
      if (response.status === 401 && url.includes("/api/") && !url.includes("/api/auth/")) setPhase("login");
      return response;
    };
    window.fetch = Object.assign(guarded, original);
    return () => {
      window.fetch = original;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/auth/session")
      .then((response) => response.json())
      .then((info: { required: boolean; configured: boolean; authenticated: boolean }) => {
        if (cancelled) return;
        setRequired(info.required);
        setConfigured(info.configured);
        setPhase(info.authenticated ? "ok" : "login");
      })
      .catch(() => {
        // Servidor fora do ar: mostra o sistema, que já explica a falha de dados.
        if (!cancelled) setPhase("ok");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (phase === "login") input.current?.focus();
  }, [phase]);

  const login = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (!password || busy) return;
      setBusy(true);
      setError(null);
      try {
        const response = await fetch("/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ password })
        });
        if (response.ok) {
          setPassword("");
          setPhase("ok");
          return;
        }
        const payload = (await response.json().catch(() => ({}))) as { error?: string };
        setError(payload.error ?? "Não foi possível entrar.");
        input.current?.select();
      } catch {
        setError("Sem conexão com o servidor.");
      } finally {
        setBusy(false);
      }
    },
    [busy, password]
  );

  const logout = useCallback(async () => {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    setPhase("login");
  }, []);

  if (phase === "checking") {
    return <div className="auth-screen" aria-busy="true" aria-label="Verificando acesso" />;
  }

  if (phase === "login") {
    return (
      <main className="auth-screen">
        <form className="auth-card" onSubmit={login}>
          <img className="auth-logo" src="/brand/pegasus.png" alt="" width="96" height="80" />
          <h1>Pegasus</h1>
          <p>Acompanhamento de equipes e veículos</p>
          {configured ? (
            <>
              <label htmlFor="auth-password">Senha de acesso</label>
              <input
                id="auth-password"
                ref={input}
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? "auth-error" : undefined}
              />
              <div id="auth-error" className="auth-error" role="alert" aria-live="polite">
                {error}
              </div>
              <button type="submit" disabled={busy || !password}>
                {busy ? "Entrando…" : "Entrar"}
              </button>
            </>
          ) : (
            <div className="auth-error" role="alert">
              Acesso ainda não configurado. Defina a variável APP_PASSWORD no servidor e publique de novo.
            </div>
          )}
        </form>
      </main>
    );
  }

  return <AuthContext.Provider value={{ required, logout }}>{children}</AuthContext.Provider>;
}
