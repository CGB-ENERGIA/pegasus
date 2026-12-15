import { handle } from "../server/app";

/**
 * Entrada do Vercel (runtime Bun): uma única função atende todas as rotas `/api/*`.
 * O `vercel.json` reescreve `/api/*` para cá.
 */
Bun.serve({
  idleTimeout: 255, // a rotina agendada trabalha por minutos; o padrão (10 s) derrubaria a conexão
  async fetch(request) {
    const response = await handle(request);
    return response ?? new Response("Não encontrado.", { status: 404 });
  }
});
