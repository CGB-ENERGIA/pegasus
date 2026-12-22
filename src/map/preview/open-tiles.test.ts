import { expect, test } from "bun:test";
import { tilePlace, tilesAlong } from "./open-tiles";

const inside = (tiles: Array<{ x: number; y: number }>, longitude: number, latitude: number) => {
  const { x, y } = tilePlace(longitude, latitude);
  return tiles.some((tile) => tile.x === Math.floor(x) && tile.y === Math.floor(y));
};

test("blocos da rota cobrem o caminho entre sinais distantes e a beirada dele", () => {
  const tiles = tilesAlong([{ longitude: -44.7, latitude: -4.2 }, { longitude: -44.58, latitude: -4.2 }]);
  for (let step = 0; step <= 20; step += 1) {
    const longitude = -44.7 + (0.12 * step) / 20;
    expect(inside(tiles, longitude, -4.2)).toBe(true);
    expect(inside(tiles, longitude, -4.2 + 0.004)).toBe(true);
    expect(inside(tiles, longitude, -4.2 - 0.004)).toBe(true);
  }
  expect(tiles.length).toBeLessThan(30);
});
