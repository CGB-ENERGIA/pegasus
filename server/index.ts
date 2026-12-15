import { resolve } from "node:path";
import { handle } from "./app";
import { syncSgpo } from "./sgpo";
import { startTicketlogScheduler } from "./ticketlog-sync";
import { startTrackceoScheduler } from "./trackceo-sync";

/**
 * Servidor local (e de qualquer hospedagem com processo contínuo): API + interface compilada.
 * No Vercel quem atende é `api/server.ts`, que usa o mesmo `handle`.
 */
const port = Number(Bun.env.PORT || 3001);
const distDirectory = resolve(import.meta.dir, "../dist");

Bun.serve({
  port,
  idleTimeout: 60,
  async fetch(request) {
    const api = await handle(request);
    if (api) return api;

    if (request.method !== "GET" && request.method !== "HEAD") {
      return Response.json({ error: "Método não permitido." }, { status: 405 });
    }

    const url = new URL(request.url);
    const pathname = url.pathname === "/" ? "/index.html" : url.pathname;
    const candidate = resolve(distDirectory, `.${pathname}`);
    const file = Bun.file(candidate);
    if (candidate.startsWith(distDirectory) && (await file.exists())) {
      return new Response(file);
    }

    const index = Bun.file(resolve(distDirectory, "index.html"));
    if (await index.exists()) return new Response(index);
    return Response.json({ error: "Frontend não compilado. Use `bun run dev`." }, { status: 404 });
  }
});

console.log(`Pegasus API disponível em http://127.0.0.1:${port}`);
startTrackceoScheduler();
startTicketlogScheduler();

// Programações do SGPO: consulta na partida e a cada 5 minutos (só o que mudou, depois da primeira vez).
const refreshSgpo = () => void syncSgpo().catch(() => undefined);
refreshSgpo();
setInterval(refreshSgpo, 5 * 60_000);
