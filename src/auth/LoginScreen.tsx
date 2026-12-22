import { ArrowRight } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { CALM_LIMIT_MS, GATE_FACETS, calmDetector, introDuration, introMode, litFacets } from "./scene/choreography";
import type { LoginScene } from "./scene/login-scene";
import "./auth.css";

const SEEN_KEY = "pegasus.login.seen";
/** Saída da versão parada, em ms. Igual à transição de `.login.is-leaving` no CSS. */
const STATIC_EXIT_MS = 520;

type Stage = "loading" | "live" | "static";

function readIntro() {
  if (typeof window === "undefined") return "short" as const;
  let seen = false;
  try {
    seen = localStorage.getItem(SEEN_KEY) === "1";
  } catch {
    // Sem armazenamento: a abertura completa toca de novo.
  }
  return introMode({
    seen,
    reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    webgl: typeof WebGL2RenderingContext !== "undefined"
  });
}

/** Espera o sistema terminar de montar atrás, para a decolagem sair fluida. */
function whenCalm(run: () => void) {
  const calm = calmDetector();
  let handle = 0;
  const finish = () => {
    window.clearTimeout(limit);
    cancelAnimationFrame(handle);
    run();
  };
  const check = (now: number) => {
    if (calm(now)) finish();
    else handle = requestAnimationFrame(check);
  };
  handle = requestAnimationFrame(check);
  // Aba escondida não recebe quadros.
  const limit = window.setTimeout(finish, CALM_LIMIT_MS + 400);
  return () => {
    window.clearTimeout(limit);
    cancelAnimationFrame(handle);
  };
}

interface LoginScreenProps {
  configured: boolean;
  /** Senha aceita: o sistema já está montado atrás e esta tela deve sair. */
  leaving: boolean;
  /** Devolve a mensagem de erro, ou null quando a senha foi aceita. */
  onSubmit: (password: string) => Promise<string | null>;
  onGone: () => void;
  /** Adianta o carregamento do sistema enquanto a pessoa digita. */
  warmUp?: () => void;
}

export function LoginScreen({ configured, leaving, onSubmit, onGone, warmUp }: LoginScreenProps) {
  const [intro] = useState(readIntro);
  const [stage, setStage] = useState<Stage>(intro === "static" ? "static" : "loading");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** O sistema já montou atrás: a tela pode sair. */
  const [departing, setDeparting] = useState(false);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const hero = useRef<HTMLDivElement | null>(null);
  const gate = useRef<HTMLDivElement | null>(null);
  const input = useRef<HTMLInputElement | null>(null);
  const scene = useRef<LoginScene | null>(null);
  const typed = useRef(0);
  const gone = useRef(onGone);
  gone.current = onGone;

  useEffect(() => {
    input.current?.focus();
  }, []);

  useEffect(() => {
    if (intro === "static") return;
    let cancelled = false;
    const surface = canvas.current;
    const giveUp = () => {
      scene.current?.dispose();
      scene.current = null;
      if (!cancelled) setStage("static");
    };
    surface?.addEventListener("webglcontextlost", giveUp);
    import("./scene/login-scene")
      .then(({ createLoginScene }) => {
        if (cancelled || !surface || !hero.current || !gate.current) return;
        scene.current = createLoginScene({ canvas: surface, hero: hero.current, gate: gate.current, intro });
        scene.current.setCharacters(typed.current);
        setStage("live");
        try {
          localStorage.setItem(SEEN_KEY, "1");
        } catch {
          // Sem armazenamento, segue sem lembrar.
        }
      })
      .catch(giveUp);
    return () => {
      cancelled = true;
      surface?.removeEventListener("webglcontextlost", giveUp);
      scene.current?.dispose();
      scene.current = null;
    };
  }, [intro]);

  useEffect(() => {
    if (!warmUp) return;
    const timer = window.setTimeout(warmUp, introDuration(intro) * 1000 + 600);
    return () => window.clearTimeout(timer);
  }, [intro, warmUp]);

  useEffect(() => {
    if (!leaving) return;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      gone.current();
    };
    input.current?.blur();
    const current = scene.current;
    let timer = 0;
    current?.prepare();
    const stopWaiting = whenCalm(() => {
      setDeparting(true);
      current?.setBusy(false);
      if (current) void current.launch().then(finish);
      else timer = window.setTimeout(finish, STATIC_EXIT_MS);
    });
    const skip = (event: Event) => {
      if (event instanceof KeyboardEvent && event.repeat) return;
      finish();
    };
    window.addEventListener("pointerdown", skip);
    window.addEventListener("keydown", skip);
    return () => {
      finished = true;
      stopWaiting();
      window.clearTimeout(timer);
      window.removeEventListener("pointerdown", skip);
      window.removeEventListener("keydown", skip);
    };
  }, [leaving]);

  const change = (value: string) => {
    typed.current = value.length;
    setPassword(value);
    setError(null);
    scene.current?.setCharacters(value.length);
  };

  const submit = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (!password || busy || leaving) return;
      setBusy(true);
      setError(null);
      scene.current?.setBusy(true);
      const problem = await onSubmit(password);
      scene.current?.setBusy(false);
      setBusy(false);
      if (!problem) return;
      setError(problem);
      scene.current?.fail();
      input.current?.focus();
      input.current?.select();
    },
    [busy, leaving, onSubmit, password]
  );

  const lit = error ? 0 : litFacets(password.length);

  return (
    <main className={`login${departing ? " is-leaving" : ""}`} data-stage={stage} aria-hidden={leaving || undefined}>
      <canvas ref={canvas} className="login-canvas" aria-hidden="true" />
      <div ref={hero} className="login-hero">
        {stage === "static" && <img src="/brand/pegasus.png" alt="" />}
      </div>
      <header className="login-name">
        <h1>Pegasus</h1>
        <p>Acompanhamento de equipes e veículos</p>
      </header>
      <div ref={gate} className="login-gate">
        {stage === "static" && (
          <svg viewBox="-2 -3 4 6" aria-hidden="true">
            {GATE_FACETS.map(({ color, points }, index) => (
              <polygon
                key={index}
                points={points.map(([x, y]) => `${x},${-y}`).join(" ")}
                fill={color}
                className={index < lit ? "is-lit" : undefined}
              />
            ))}
          </svg>
        )}
      </div>
      {configured ? (
        <form className={`login-form${error ? " has-error" : ""}`} onSubmit={submit}>
          <label htmlFor="auth-password">{leaving ? "Abrindo o sistema" : "Senha de acesso"}</label>
          <div className="login-bar" aria-busy={busy || leaving}>
            <input
              id="auth-password"
              ref={input}
              type="password"
              autoComplete="current-password"
              value={password}
              readOnly={leaving}
              onChange={(event) => change(event.target.value)}
              aria-invalid={error ? true : undefined}
              aria-describedby="auth-error"
            />
            <button type="submit" aria-label="Entrar" disabled={busy || leaving || !password}>
              <ArrowRight size={20} strokeWidth={2} aria-hidden="true" />
            </button>
            <span className="login-sweep" aria-hidden="true" />
          </div>
          <p id="auth-error" className="login-error" role="alert">
            {error}
          </p>
        </form>
      ) : (
        <div className="login-form">
          <p className="login-error" role="alert">
            Acesso ainda não configurado. Defina a variável APP_PASSWORD no servidor e publique de novo.
          </p>
        </div>
      )}
    </main>
  );
}
