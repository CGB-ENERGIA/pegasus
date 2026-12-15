import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

function loadEnv(path) {
  const text = readFileSync(path, "utf8");
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq < 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    out[key] = value;
  }
  return out;
}

function md5(value) {
  return createHash("md5").update(value).digest("hex");
}

const env = loadEnv(resolve(process.cwd(), ".env"));
const account = env.TRACKCEO_ACCOUNT;
const password = env.TRACKCEO_PASSWORD;

if (!account || !password) {
  console.log(JSON.stringify({ ok: false, error: "Credenciais ausentes no .env" }));
  process.exit(1);
}

const time = Math.floor(Date.now() / 1000);
const signature = md5(`${md5(password)}${time}`);
const params = new URLSearchParams({
  time: String(time),
  account,
  signature,
});

const url = `https://api.trackceo.com/api/authorization?${params}`;
const response = await fetch(url);
const text = await response.text();
let payload;
try {
  payload = JSON.parse(text);
} catch {
  payload = { raw: text.slice(0, 500) };
}

const token = payload?.record?.access_token;
console.log(
  JSON.stringify(
    {
      ok: response.ok && payload?.code === 0 && Boolean(token),
      http: response.status,
      code: payload?.code ?? null,
      message: payload?.message ?? null,
      expires_in: payload?.record?.expires_in ?? null,
      token_preview: token ? `${token.slice(0, 8)}…${token.slice(-6)}` : null,
      token_length: token ? token.length : 0,
    },
    null,
    2
  )
);
