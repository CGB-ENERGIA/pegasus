import { expect, test } from "bun:test";
import { followVehicle, keepsSelection, withOpened } from "./open-vehicle";

const [a, b, hidden] = [{ id: "a" }, { id: "b" }, { id: "reserva" }];

test("veículo fora dos filtros só continua aberto quando foi pedido por outra página", () => {
  expect(keepsSelection("a", [a, b], null)).toBe(true);
  expect(keepsSelection("reserva", [a, b], null)).toBe(false);
  expect(keepsSelection("reserva", [a, b], "reserva")).toBe(true);
  // Pedir um não segura outro.
  expect(keepsSelection("reserva", [a, b], "a")).toBe(false);
});

test("o mapa mostra o veículo aberto, sem repetir quem já está nele", () => {
  expect(withOpened([a], [a, b], [a, b, hidden], "b", null)).toEqual([a, b]);
  expect(withOpened([a], [a, b], [a, b, hidden], "a", null)).toEqual([a]);
  expect(withOpened([a], [a, b], [a, b, hidden], "reserva", null)).toEqual([a]);
  expect(withOpened([a], [a, b], [a, b, hidden], "reserva", "reserva")).toEqual([a, hidden]);
  expect(withOpened([a], [a, b], [a, b, hidden], null, null)).toEqual([a]);
});

const day = [{ id: "97158", imei: "97158", plate: "SNX2B54" }, { id: "66394", imei: "66394", plate: "SAO-1A23" }, { id: "fleet:ROV1J63", imei: "fleet:ROV1J63", plate: "ROV1J63" }];

test("ao trocar de dia, o mesmo carro é achado pela placa: o código muda entre o ao vivo e o histórico", () => {
  expect(followVehicle({ plate: "SNX2B54", imei: "863874080697158" }, day)).toBe("97158");
  expect(followVehicle({ plate: "SAO1A23", imei: "1" }, day)).toBe("66394");
  // Sem movimento no dia, o carro vem só do cadastro da frota.
  expect(followVehicle({ plate: "ROV1J63", imei: "350218700134567" }, day)).toBe("fleet:ROV1J63");
});

test("carro que não existe no outro dia, ou nenhum escolhido, não abre outro no lugar", () => {
  expect(followVehicle({ plate: "AAA0A00", imei: "1" }, day)).toBeNull();
  expect(followVehicle(null, day)).toBeNull();
});

test("placa repetida ou não informada: só vale com o mesmo rastreador", () => {
  const unnamed = [{ id: "a", imei: "350000000011111", plate: "NÃO INFORMADO" }, { id: "b", imei: "350000000022222", plate: "NÃO INFORMADO" }];
  expect(followVehicle({ plate: "NÃO INFORMADO", imei: "22222" }, unnamed)).toBe("b");
  expect(followVehicle({ plate: "NÃO INFORMADO", imei: "33333" }, unnamed)).toBeNull();
  expect(followVehicle({ plate: "", imei: "33333" }, [{ id: "c", imei: "44444", plate: "" }])).toBeNull();
});
