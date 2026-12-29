import { expect, test } from "bun:test";
import { createDocumentSource, documentFile, parseDocuments } from "./fleet-documents";

const ID = "11111111-2222-4333-8444-555555555555";
const row = { id: ID, tipo: "OUTROS", titulo: "AET", vencimento: "2027-02-02", criado: "2026-01-01T00:00:00Z", arquivo: "https://arquivos.test/documentos/SMP0E54/1-aet.pdf", nome: "scan 01.PDF", tamanho: 2048 };
const settings = () => ({ url: "https://x.co", key: "k", token: "t" });

test("só entra documento com identificação e arquivo https na pasta de documentos", () => {
  const bad = [
    { ...row, id: "1" },
    { ...row, arquivo: "http://arquivos.test/documentos/SMP0E54/1.pdf" },
    { ...row, arquivo: "https://arquivos.test/oficina/1.pdf" },
    { ...row, arquivo: "https://u:p@arquivos.test/documentos/1.pdf" },
    { ...row, arquivo: "" }
  ];
  const parsed = parseDocuments([row, ...bad, null]);
  expect(parsed).toHaveLength(1);
  expect(parsed[0]).toEqual({ type: "OUTROS", title: "AET", due: "2027-02-02", created: "2026-01-01T00:00:00Z", file: { id: ID, name: "scan 01.PDF", size: 2048, view: "pdf" }, url: row.arquivo });
  expect(parseDocuments(null)).toEqual([]);
});

test("diz o que o navegador consegue mostrar, pela extensão", () => {
  const view = (nome: string) => parseDocuments([{ ...row, nome }])[0].file.view;
  expect(["a.pdf", "a.JPG", "a.png", "a.heic", "a.docx", "a.svg"].map(view)).toEqual(["pdf", "image", "image", null, null, null]);
  // Sem extensão no nome, vale a do arquivo guardado.
  expect(view("AET")).toBe("pdf");
});

function sourceWith(file: () => Response) {
  const calls: Array<{ url: string; body?: unknown }> = [];
  const state = { status: 200, now: 0 };
  const source = createDocumentSource(settings, async (url, init) => {
    calls.push({ url, body: init.body ? JSON.parse(String(init.body)) : undefined });
    if (!url.includes("/rpc/")) return file();
    return state.status === 200 ? Response.json([row]) : new Response("{}", { status: state.status });
  }, () => state.now);
  return { source, calls, state };
}

test("lê uma placa por vez, guarda por um minuto e responde null sem a função no banco", async () => {
  const { source, calls, state } = sourceWith(() => new Response("x"));
  expect((await source.of("smp-0e54"))?.map((item) => item.title)).toEqual(["AET"]);
  await source.of("SMP0E54");
  expect(calls).toEqual([{ url: "https://x.co/rest/v1/rpc/pegasus_frota_documentos", body: { p_token: "t", p_placa: "SMP0E54" } }]);
  state.now = 61_000;
  await source.of("SMP0E54");
  expect(calls).toHaveLength(2);
  state.status = 404;
  expect(await source.of("AAA1A11")).toBeNull();
});

test("entrega o arquivo para ver ou baixar, com nome que diz o carro e o documento", async () => {
  const { source } = sourceWith(() => new Response("%PDF", { headers: { "Content-Type": "text/html" } }));
  const open = await documentFile(source, "SMP0E54", ID, false);
  expect(open.status).toBe(200);
  expect(await open.text()).toBe("%PDF");
  // O tipo sai da nossa lista, nunca do que o armazenamento disser.
  expect(open.headers.get("Content-Type")).toBe("application/pdf");
  expect(open.headers.get("X-Content-Type-Options")).toBe("nosniff");
  expect(open.headers.get("Cache-Control")).toBe("no-store");
  expect(open.headers.get("Content-Disposition")).toStartWith("inline;");
  const saved = await documentFile(source, "SMP0E54", ID, true);
  expect(saved.headers.get("Content-Disposition")).toBe(`attachment; filename="SMP0E54 - AET.pdf"; filename*=UTF-8''SMP0E54%20-%20AET.pdf`);
});

test("formato que o navegador não mostra vai sempre como anexo", async () => {
  const source = { of: async () => parseDocuments([{ ...row, nome: "laudo.docx", titulo: "Inspeção / 2026" }]), open: async () => new Response("x") };
  const response = await documentFile(source, "SMP0E54", ID, false);
  expect(response.headers.get("Content-Disposition")).toBe(`attachment; filename="SMP0E54 - Inspecao 2026.docx"; filename*=UTF-8''SMP0E54%20-%20Inspe%C3%A7%C3%A3o%202026.docx`);
  expect(response.headers.get("Content-Type")).toBe("application/octet-stream");
});

test("documento de outro carro, arquivo que sumiu e sistema fora do ar", async () => {
  const gone = sourceWith(() => new Response("", { status: 404 })).source;
  expect((await documentFile(gone, "SMP0E54", ID.replace("1111", "9999"), false)).status).toBe(404);
  expect((await documentFile(gone, "SMP0E54", ID, false)).status).toBe(404);
  const down = sourceWith(() => { throw new Error("https://arquivos.test/segredo"); }).source;
  const response = await documentFile(down, "SMP0E54", ID, false);
  expect(response.status).toBe(502);
  expect(await response.text()).not.toContain("arquivos.test");
});
