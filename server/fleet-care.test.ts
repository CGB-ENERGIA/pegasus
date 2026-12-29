import { expect, test } from "bun:test";
import { createCareSource, parseCare } from "./fleet-care";

const payload = {
  documentos: [{ placa: "PEB-5623", tipo: "OUTROS", titulo: "Tacógrafo", vencimento: "2026-12-27", criado: "2026-01-01T00:00:00Z" }, { placa: "", tipo: "CRLV" }],
  preventivas: [{ placa: "SMP0E54", data: "2026-11-10", km: 58689, proxima: 65689 }],
  agendamentos: [{ placa: "SMP0E54", tipo: "AGENDADO", data: "2026-12-30", base: "STI", motivo: null }],
  kms: [{ placa: "SMP0E54", km: 81219, data: "2026-12-24" }]
};

test("junta por placa, com ou sem traço", () => {
  const care = parseCare(payload);
  expect([...care.keys()].sort()).toEqual(["PEB5623", "SMP0E54"]);
  expect(care.get("PEB5623")?.documents).toEqual([{ type: "OUTROS", title: "Tacógrafo", due: "2026-12-27", created: "2026-01-01T00:00:00Z" }]);
  expect(care.get("SMP0E54")).toEqual({
    documents: [], preventive: { day: "2026-11-10", km: 58689, next: 65689 }, schedule: { type: "AGENDADO", day: "2026-12-30", base: "STI", reason: null }, km: { value: 81219, day: "2026-12-24" }
  });
  expect(parseCare(null).size).toBe(0);
});

test("uma leitura vale 10 minutos; sem a função no banco responde que não há dados, sem dizer que o carro está sem documento", async () => {
  let now = 0;
  let calls = 0;
  let status = 404;
  const source = createCareSource(() => ({ url: "https://x.co", key: "k", token: "t" }), async () => { calls += 1; return status === 200 ? Response.json(payload) : new Response("{}", { status }); }, () => now);
  expect(await source.of("SMP0E54")).toBeNull();
  status = 200;
  now += 11 * 60_000;
  expect((await source.of("smp-0e54"))?.km?.value).toBe(81219);
  expect(await source.of("AAA1A11")).toEqual({ documents: [], preventive: null, schedule: null, km: null });
  expect(calls).toBe(2);
});
