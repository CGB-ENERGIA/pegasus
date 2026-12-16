import { expect, test } from "bun:test";
import { liveAvailableFrom, nextSelection, vehicleTitle } from "./live-state";

test("Open API disponível: o painel ao vivo segue disponível mesmo com dia histórico carregado", () => {
  expect(liveAvailableFrom({ source: "import", liveAvailable: true })).toBe(true);
  expect(liveAvailableFrom({ source: "trackceo" })).toBe(true);
  expect(liveAvailableFrom({ source: "import" })).toBe(false);
});

test("ao vivo não seleciona veículo sozinho ao carregar ou atualizar", () => {
  const vehicles = [{ id: "a" }, { id: "b" }];
  expect(nextSelection(null, vehicles, "trackceo")).toBeNull();
  expect(nextSelection("zzz", vehicles, "trackceo")).toBeNull();
});

test("ao vivo mantém o veículo escolhido enquanto ele estiver na lista", () => {
  expect(nextSelection("b", [{ id: "a" }, { id: "b" }], "trackceo")).toBe("b");
});

test("histórico com até 40 veículos seleciona o primeiro; com mais, não seleciona", () => {
  expect(nextSelection(null, [{ id: "a" }], "import")).toBe("a");
  const many = Array.from({ length: 41 }, (_, i) => ({ id: String(i) }));
  expect(nextSelection(null, many, "import")).toBeNull();
});

test("título do veículo: prefixo primeiro, depois a placa; sem equipe, o nome", () => {
  expect(vehicleTitle({ name: "UHY0D09 -MA-PDS-M001M-19532", plate: "UHY0D09", team: { prefix: "MA-PDS-M001M" } })).toBe(
    "MA-PDS-M001M · UHY0D09"
  );
  expect(vehicleTitle({ name: "UHY0D09 -MA-PDS-M001M-19532", plate: "UHY0D09" })).toBe("UHY0D09 -MA-PDS-M001M-19532");
});
