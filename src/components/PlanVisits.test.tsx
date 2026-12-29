import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { PlanVisitRow } from "../../server/plan-visits";
import { VisitRow } from "./PlanVisits";

const row: PlanVisitRow = {
  id: 1, day: "2026-12-28", prefix: "MA-BCB-O002M", vehicleId: "1", plate: "SNX2B54", base: "BCB", supervisor: "RAIMUNDO ALMEIDA", category: "obra", time: null, status: "PROGRAMADA",
  note: "430122495", pep: null, city: "SAO MATEUS", state: "away", arriveAt: null, leaveAt: null, minutes: 0, still: false, shared: false, nearestM: 53_000, suspect: false, where: null, workshop: null
};

test("cada linha traz a data, para valer sozinha num print", () => {
  const html = renderToStaticMarkup(<table><tbody><VisitRow row={row} sameTeam={false} onTrace={() => undefined} /></tbody></table>);
  expect(html).toContain('<td class="visits__day">28/12<small>seg</small></td>');
});
