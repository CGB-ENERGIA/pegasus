import { createContext, useCallback, useEffect, useState, type ReactNode } from "react";
import { LoginScreen } from "./LoginScreen";
import "./auth.css";

interface AuthInfo {
  /** O servidor exige login? */
  required: boolean;
  logout: () => Promise<void>;
}

export const AuthContext = createContext<AuthInfo>({ required: false, logout: async () => undefined });

/** `entering`: senha aceita; o sistema monta atrás enquanto a tela de login sai. */
type Phase = "checking" | "login" | "entering" | "ok";

function requestUrl(input: RequestInfo | URL) {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.pathname;
  return input.url;
}

/** Pede a senha antes de mostrar o sistema; volta para o login se a sessão vencer. */
export function AuthGate({ children, warmUp }: { children: ReactNode; warmUp?: () => void }) {
  const [phase, setPhase] = useState<Phase>("checking");
  const [required, setRequired] = useState(false);
  const [configured, setConfigured] = useState(true);
  /** Muda a cada volta ao login, para a tela recomeçar do zero. */
  const [round, setRound] = useState(0);

  const askPassword = useCallback(() => {
    setPhase((current) => {
      if (current !== "login") setRound((value) => value + 1);
      return "login";
    });
  }, []);

  // Qualquer resposta 401 da API (sessão vencida) devolve o usuário ao login.
  useEffect(() => {
    const original = window.fetch;
    const guarded = async (...args: Parameters<typeof fetch>) => {
      const response = await original(...args);
      const url = requestUrl(args[0]);
      if (response.status === 401 && url.includes("/api/") && !url.includes("/api/auth/")) askPassword();
      return response;
    };
    window.fetch = Object.assign(guarded, original);
    return () => {
      window.fetch = original;
    };
  }, [askPassword]);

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

  const login = useCallback(async (password: string) => {
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password })
      });
      if (response.ok) {
        setPhase("entering");
        return null;
      }
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      return payload.error ?? "Não foi possível entrar.";
    } catch {
      return "Sem conexão com o servidor.";
    }
  }, []);

  const enter = useCallback(() => setPhase((current) => (current === "entering" ? "ok" : current)), []);

  const logout = useCallback(async () => {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    askPassword();
  }, [askPassword]);

  if (phase === "checking") {
    return <div className="auth-screen" aria-busy="true" aria-label="Verificando acesso" />;
  }

  return (
    <>
      {phase !== "login" && (
        <AuthContext.Provider key="app" value={{ required, logout }}>
          {children}
        </AuthContext.Provider>
      )}
      {phase !== "ok" && (
        <LoginScreen
          key={`login-${round}`}
          configured={configured}
          leaving={phase === "entering"}
          onSubmit={login}
          onGone={enter}
          warmUp={warmUp}
        />
      )}
    </>
  );
}
