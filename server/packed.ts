/**
 * Respostas grandes saem comprimidas e em fluxo. A Vercel recusa resposta de função acima de 4,5 MB que não seja
 * em fluxo, e um mês de Análises passa de 13 MB antes de comprimir.
 */
const LARGE_BYTES = 256 * 1024;

const acceptsGzip = (request: Request) =>
  (request.headers.get("Accept-Encoding") ?? "").split(",").some((item) => /^\s*gzip\s*(;\s*q=(?!0(\.0*)?\s*$).*)?$/i.test(item));

export async function packLarge(request: Request, response: Response): Promise<Response> {
  if (!response.body || !/^application\/json/i.test(response.headers.get("Content-Type") ?? "") || response.headers.has("Content-Encoding")) return response;
  const bytes = new Uint8Array(await response.arrayBuffer());
  const headers = new Headers(response.headers);
  headers.delete("Content-Length");
  const init = { status: response.status, statusText: response.statusText, headers };
  if (bytes.length < LARGE_BYTES) return new Response(bytes, init);
  headers.append("Vary", "Accept-Encoding");
  const gzip = acceptsGzip(request);
  if (gzip) headers.set("Content-Encoding", "gzip");
  return new Response(new Blob([gzip ? Bun.gzipSync(bytes) : bytes]).stream(), init);
}
