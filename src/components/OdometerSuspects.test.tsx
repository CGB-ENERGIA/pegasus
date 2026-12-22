import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { OdometerSuspects, suspectsText } from "./OdometerSuspects";

const list = [
  { plate: "UHY1H51", days: 4, odometerKm: 701, gpsKm: 1096.2 },
  { plate: "ROU6D57", days: 1, odometerKm: 6.2, gpsKm: 249.6 }
];

test("mostra placa, dias com falha e os dois números", () => {
  const html = renderToStaticMarkup(<OdometerSuspects suspects={list} days={7} />);
  expect(html).toContain("2 veículos");
  expect(html).toContain("UHY1H51");
  expect(html).toContain("4 dias");
  expect(html).toContain("1 dia<");
  expect(html).toContain("249,6 km");
});

test("sem falha não ocupa espaço", () => {
  expect(renderToStaticMarkup(<OdometerSuspects suspects={[]} days={7} />)).toBe("");
});

test("o texto copiado serve para mandar à TrackCEO", () => {
  expect(suspectsText(list, 7)).toBe(
    "Hodômetro com falha nos últimos 7 dias (hodômetro x GPS, só nos dias com falha):\n" +
      "UHY1H51: 701 km x 1.096,2 km, 4 dias\n" +
      "ROU6D57: 6,2 km x 249,6 km, 1 dia"
  );
});
