/**
 * Sobe para o armazenamento do Vercel (Blob) os dados já montados localmente, para não refazer
 * horas de histórico: histórico por dia, caches de aparelhos/quilometragem/locais e a planilha
 * de abastecimentos.
 *
 * Uso (na pasta do projeto, depois de conectar o Blob e rodar `vercel link`):
 *   vercel env pull .env.vercel --environment=production
 *   bun --env-file=.env.vercel scripts/push-data.ts
 *
 * O arquivo .env.vercel guarda credenciais: não versionar (já está no .gitignore) e apagar depois.
 */
import { resolve } from "node:path";
import { createBlobStore, createFsStore } from "../server/storage";

if (!process.env.BLOB_READ_WRITE_TOKEN && !(process.env.BLOB_STORE_ID && process.env.VERCEL_OIDC_TOKEN)) {
  console.error("Sem credencial do Blob no ambiente. Rode `vercel env pull .env.vercel` e use --env-file.");
  process.exit(1);
}

const local = createFsStore(resolve(import.meta.dir, "../data"));
const remote = createBlobStore();

const ALVOS = [
  "history/",
  "history-meta/",
  "imports/fuel-refills.xlsx",
  "cache/trackceo-devices.json",
  "cache/trackceo-mileage.json",
  "cache/fuel-stations.json",
  "cache/hotels.json"
];

let enviados = 0;
let iguais = 0;
for (const alvo of ALVOS) {
  for (const item of await local.list(alvo)) {
    const existente = await remote.stat(item.key);
    if (existente && existente.size === item.size) {
      iguais += 1;
      continue;
    }
    const bytes = await local.getBytes(item.key);
    if (!bytes) continue;
    await remote.putBytes(item.key, bytes);
    enviados += 1;
    console.log(`enviado: ${item.key} (${(item.size / 1024).toFixed(0)} KB)`);
  }
}
console.log(`Pronto: ${enviados} enviados, ${iguais} já estavam lá.`);
