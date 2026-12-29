import { expect, test } from "bun:test";
import { packLarge } from "./packed";

const ask = (accept = "gzip, br") => new Request("http://x/api/analytics", { headers: { "Accept-Encoding": accept } });
const big = { rows: Array.from({ length: 20_000 }, (_, index) => ({ index, place: "Base Bacabal" })) };

test("resposta grande sai comprimida e em fluxo, com o mesmo conteúdo", async () => {
  const packed = await packLarge(ask(), Response.json(big, { headers: { "Cache-Control": "no-store" } }));
  expect(packed.headers.get("Content-Encoding")).toBe("gzip");
  expect(packed.headers.get("Cache-Control")).toBe("no-store");
  expect(packed.headers.get("Vary")).toContain("Accept-Encoding");
  expect(packed.headers.get("Content-Length")).toBeNull();
  const bytes = new Uint8Array(await packed.arrayBuffer());
  expect(bytes.length).toBeLessThan(JSON.stringify(big).length / 4);
  expect(JSON.parse(new TextDecoder().decode(Bun.gunzipSync(bytes)))).toEqual(big);
});

test("quem não aceita gzip recebe o conteúdo sem compressão", async () => {
  for (const accept of ["identity", "gzip;q=0"]) {
    const packed = await packLarge(ask(accept), Response.json(big));
    expect(packed.headers.get("Content-Encoding")).toBeNull();
    expect(await packed.json()).toEqual(big);
  }
});

test("resposta pequena, arquivo e resposta sem corpo passam como estão", async () => {
  const small = await packLarge(ask(), Response.json({ ok: true }, { status: 201 }));
  expect([small.status, small.headers.get("Content-Encoding"), await small.json()]).toEqual([201, null, { ok: true }]);
  const file = new Response(new Uint8Array(500_000), { headers: { "Content-Type": "application/pdf" } });
  expect(await packLarge(ask(), file)).toBe(file);
  const none = new Response(null, { status: 204 });
  expect(await packLarge(ask(), none)).toBe(none);
});
