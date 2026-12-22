/** Foto de satélite: endereço dos blocos, nitidez disponível no lugar e a cor de um ponto. */

export const SATELLITE_TILES = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";

function tilePoint(longitude: number, latitude: number, zoom: number) {
  const n = 2 ** zoom;
  const lat = (latitude * Math.PI) / 180;
  return { x: ((longitude + 180) / 360) * n, y: ((1 - Math.log(Math.tan(lat) + 1 / Math.cos(lat)) / Math.PI) / 2) * n };
}
const address = (x: number, y: number, zoom: number) =>
  SATELLITE_TILES.replace("{z}", String(zoom)).replace("{y}", String(Math.floor(y))).replace("{x}", String(Math.floor(x)));

/** Onde não há foto de perto, o servidor manda um aviso (poucos KB) no lugar da imagem. */
export async function sharpestZoom(latitude: number, longitude: number) {
  const zooms = [19, 18];
  const sizes = await Promise.all(
    zooms.map((zoom) => {
      const { x, y } = tilePoint(longitude, latitude, zoom);
      return fetch(address(x, y, zoom), { signal: AbortSignal.timeout(4000) })
        .then(async (response) => (response.ok ? (await response.blob()).size : 0))
        .catch(() => 0);
    })
  );
  return zooms.find((_, index) => sizes[index] > 3000) ?? 17;
}

export type Rgb = [number, number, number];
const PHOTO_ZOOM = 17;
const KEEP = 80;
const SIDE = 256;
const photos = new Map<string, Promise<Uint8ClampedArray | null>>();

function loadPhoto(x: number, y: number) {
  const key = `${Math.floor(x)}/${Math.floor(y)}`;
  let photo = photos.get(key);
  if (!photo) {
    photo = fetch(address(x, y, PHOTO_ZOOM))
      .then((response) => (response.ok ? response.blob() : Promise.reject(new Error())))
      .then(createImageBitmap)
      .then((image) => {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = SIDE;
        const pen = canvas.getContext("2d", { willReadFrequently: true });
        pen?.drawImage(image, 0, 0);
        image.close();
        return pen?.getImageData(0, 0, SIDE, SIDE).data ?? null;
      })
      .catch(() => null);
    photos.set(key, photo);
    if (photos.size > KEEP) photos.delete(photos.keys().next().value!);
  }
  return photo;
}

/** Cor média de um ponto da foto, de 0 a 1; null sem foto. */
export async function photoColor(longitude: number, latitude: number): Promise<Rgb | null> {
  const { x, y } = tilePoint(longitude, latitude, PHOTO_ZOOM);
  const data = await loadPhoto(x, y);
  if (!data) return null;
  const [px, py] = [Math.floor((x % 1) * SIDE), Math.floor((y % 1) * SIDE)];
  const sum: Rgb = [0, 0, 0];
  let count = 0;
  for (let dx = -1; dx <= 1; dx += 1)
    for (let dy = -1; dy <= 1; dy += 1) {
      const [cx, cy] = [px + dx, py + dy];
      if (cx < 0 || cy < 0 || cx >= SIDE || cy >= SIDE) continue;
      const at = (cy * SIDE + cx) * 4;
      for (const channel of [0, 1, 2]) sum[channel] += data[at + channel] / 255;
      count += 1;
    }
  return count ? (sum.map((value) => value / count) as Rgb) : null;
}
