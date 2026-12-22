import { expect, test } from "bun:test";
import type { DashboardData } from "../src/types";
import { newestDashboard } from "./live";

const snapshot = (savedAt: number, name: string) => ({ savedAt, dashboard: { vehicles: [], name } as unknown as DashboardData });

test("o rastro continua da posição mais nova: a gravada vence a memória antiga de outra instância, e vice-versa", () => {
  const old = snapshot(1000, "memória de minutos atrás");
  const fresh = snapshot(9000, "gravada na volta anterior");
  expect(newestDashboard(old, fresh)).toBe(fresh.dashboard);
  expect(newestDashboard(fresh, old)).toBe(fresh.dashboard);
});

test("com uma só, vale ela; sem nenhuma, começa do zero", () => {
  const only = snapshot(1000, "única");
  expect(newestDashboard(null, only)).toBe(only.dashboard);
  expect(newestDashboard(only, null)).toBe(only.dashboard);
  expect(newestDashboard(null, null)).toBeNull();
});
