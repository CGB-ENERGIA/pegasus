import { spawn } from "node:child_process";
import { chromium } from "playwright";
import { inflateRawSync } from "node:zlib";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import * as XLSX from "xlsx";

const root = resolve(import.meta.dirname, "..");
const statusPath = resolve(root, "data/sync/ticketlog-status.json");
const otpPath = resolve(root, "data/sync/ticketlog-otp.json");
const accessPath = resolve(root, "data/sync/ticketlog-access.json");
const profileDir = resolve(root, "data/sync/ticketlog-profile");
const importDir = resolve(root, "data/imports");
const fuelPath = resolve(importDir, "fuel-refills.xlsx");
const OTP_WAIT_MS = 15 * 60 * 1000;
const REPORT_WAIT_MS = 8 * 60 * 1000;
const CLIENT_CODE = "70411";
const chromeScript = resolve(root, "server/ticketlog-chrome.ps1");
const chromeResultPath = resolve(root, "data/sync/ticketlog-chrome-result.txt");

async function loadEnv() {
  let text = "";
  try {
    text = await readFile(resolve(root, ".env"), "utf8");
  } catch {
    return;
  }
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
    if (!process.env[key]) process.env[key] = value;
  }
}

function saoPauloParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).formatToParts(date);
  const pick = (type) => parts.find((part) => part.type === type)?.value ?? "";
  return {
    day: `${pick("year")}-${pick("month")}-${pick("day")}`,
    label: `${pick("day")}/${pick("month")} ${pick("hour")}:${pick("minute")}`
  };
}

function brDate(day) {
  const [year, month, date] = day.split("-");
  return `${date}/${month}/${year}`;
}

function previousMonthStart(day) {
  const [year, month] = day.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 2, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-01`;
}

async function writeStatus(patch) {
  await mkdir(resolve(root, "data/sync"), { recursive: true });
  let current = {};
  try {
    current = JSON.parse(await readFile(statusPath, "utf8"));
  } catch {
    current = {};
  }
  const next = { ...current, ...patch, updatedAt: Date.now() };
  await writeFile(statusPath, JSON.stringify(next, null, 2));
  return next;
}

async function readAccess() {
  const user = (process.env.TICKETLOG_USER ?? "").trim();
  const password = process.env.TICKETLOG_PASSWORD ?? "";
  if (user && password) return { user, password };
  try {
    const stored = JSON.parse(await readFile(accessPath, "utf8"));
    if (stored?.user && stored?.password) {
      return { user: String(stored.user), password: String(stored.password) };
    }
  } catch {
    return null;
  }
  return null;
}

function isPortal(url) {
  return /plataforma\.ticketlog\.com\.br/i.test(url) && !/login-callback/i.test(url);
}

function isOtpPage(url, text) {
  return /\/step\/otp/i.test(url) || /código de verificação|codigo de verificacao|código enviado|digite o código/i.test(text);
}

async function pageText(page) {
  try {
    return await page.locator("body").innerText({ timeout: 3000 });
  } catch {
    return "";
  }
}

async function waitForOtp(page) {
  await rm(otpPath, { force: true });
  await writeStatus({
    running: true,
    state: "otp",
    needsOtp: true,
    message: "Informe o código do Sou Log",
    error: null
  });

  const deadline = Date.now() + OTP_WAIT_MS;
  while (Date.now() < deadline) {
    let payload = null;
    try {
      payload = JSON.parse(await readFile(otpPath, "utf8"));
    } catch {
      payload = null;
    }
    const code = String(payload?.code ?? "").replace(/\s+/g, "");
    if (code) {
      await rm(otpPath, { force: true });
      await writeStatus({
        state: "running",
        needsOtp: false,
        message: "Confirmando o código do Sou Log"
      });
      await fillOtp(page, code);
      await page.waitForTimeout(2500);
      const text = await pageText(page);
      if (isOtpPage(page.url(), text) && /inválid|invalido|incorret|expirou|não confere|nao confere/i.test(text)) {
        await writeStatus({
          state: "otp",
          needsOtp: true,
          message: "O Sou Log não aceitou o código. Informe de novo."
        });
        continue;
      }
      return;
    }
    await page.waitForTimeout(1000);
  }
  throw new Error("O código do Sou Log não foi informado a tempo.");
}

async function fillOtp(page, code) {
  const boxes = page.locator(
    'input[autocomplete="one-time-code"], input[name*="code" i], input[id*="code" i], input[name*="otp" i], input[id*="otp" i], input[inputmode="numeric"], input[type="tel"], input[type="text"]'
  );
  const count = await boxes.count();
  const visible = [];
  for (let index = 0; index < count; index += 1) {
    const box = boxes.nth(index);
    if (await box.isVisible().catch(() => false)) visible.push(box);
  }
  if (visible.length >= code.length && visible.length > 1 && visible.length <= 8) {
    for (let index = 0; index < code.length; index += 1) {
      await visible[index].fill(code[index] ?? "");
    }
  } else if (visible.length) {
    await visible[0].fill(code);
  } else {
    throw new Error("A tela do código do Sou Log não mostrou o campo.");
  }

  const submit = page.getByRole("button", { name: /continuar|verificar|confirmar|entrar|validar|enviar/i }).first();
  if (await submit.isVisible().catch(() => false)) {
    await submit.click();
  } else {
    await page.keyboard.press("Enter");
  }
}

async function acceptTrustedDevice(page) {
  const text = await pageText(page);
  if (!/trusted-device|dispositivo|lembrar|confiar/i.test(`${page.url()} ${text}`)) return;
  const button = page.getByRole("button", { name: /confiar|lembrar|continuar|sim|confirmar|aceitar/i }).first();
  if (await button.isVisible().catch(() => false)) {
    await button.click();
    await page.waitForTimeout(1500);
  }
}

async function login(page, access) {
  await writeStatus({ message: "Entrando no Sou Log" });
  await page.goto("https://plataforma.ticketlog.com.br", {
    waitUntil: "domcontentloaded",
    timeout: 45000
  });
  await page.waitForTimeout(2000);

  if (isPortal(page.url()) && !(await page.locator("#Username").count())) {
    return;
  }

  const username = page.locator("#Username");
  if (await username.count()) {
    await username.fill(access.user);
    await page.locator("#Password").fill(access.password);
    const remember = page.locator("#RememberLogin");
    if (await remember.count()) await remember.check().catch(() => {});
    await page.locator("#login").click();
  }

  const deadline = Date.now() + 45000;
  while (Date.now() < deadline) {
    const url = page.url();
    const text = await pageText(page);
    if (isOtpPage(url, text)) {
      await waitForOtp(page);
      continue;
    }
    if (/trusted-device/i.test(url)) {
      await acceptTrustedDevice(page);
      await page.waitForTimeout(1000);
      continue;
    }
    if (isPortal(url)) return;
    if (/senha|usuário|usuario|inválid|invalido|incorret/i.test(text) && /step\/password|login/i.test(url)) {
      throw new Error("O Sou Log não aceitou o acesso configurado.");
    }
    await page.waitForTimeout(1000);
  }
  throw new Error("O Sou Log não concluiu o acesso.");
}

async function openReportForm(page) {
  await writeStatus({ message: "Abrindo Transações por veículo" });
  // Caminho que o próprio portal novo usa para abrir a tela antiga (rota /legacy com o caminho em base64).
  const legacyPath = "GoodManagerSSL/Fuel/FuelRelatorioTransacoesPorVeiculoForm.cfm";
  const legacyLink = encodeURIComponent(Buffer.from(legacyPath).toString("base64"));
  await page
    .goto(`https://plataforma.ticketlog.com.br/legacy?link=${legacyLink}`, {
      waitUntil: "domcontentloaded",
      timeout: 45000
    })
    .catch(() => undefined);
  await page.waitForTimeout(2500);
  const viaPortal = await pageText(page).catch(() => "");
  if (/transaç|transac|período|periodo|veículo|veiculo/i.test(viaPortal) && !/autenticacao/i.test(page.url())) return page;

  // O endereço antigo redireciona para a tela de login do sistema antigo (/autenticacao/), que não
  // aceita a sessão do portal novo. A navegação então é cancelada: tratamos o erro e seguimos pelo portal.
  await page
    .goto("https://legacy-soulog.ticketlog.com.br/GoodManagerSSL/Fuel/FuelRelatorioTransacoesPorVeiculoForm.cfm", {
      waitUntil: "domcontentloaded",
      timeout: 45000
    })
    .catch(() => undefined);
  await page.waitForTimeout(2500);
  let text = await pageText(page).catch(() => "");
  if (!/autenticacao/i.test(page.url()) && /transaç|transac|período|periodo|veículo|veiculo/i.test(text)) return page;

  await page.goto("https://plataforma.ticketlog.com.br/reports", {
    waitUntil: "domcontentloaded",
    timeout: 45000
  });
  await page.waitForTimeout(2500);
  const link = page.getByText(/transações por veículo|transacoes por veiculo/i).first();
  if (await link.isVisible().catch(() => false)) {
    await link.click();
    await page.waitForTimeout(3000);
  }
  const frame = page.frames().find((item) => /FuelRelatorioTransacoesPorVeiculo/i.test(item.url()));
  if (frame) return frame;
  text = await pageText(page);
  if (/transaç|transac|período|periodo/i.test(text)) return page;
  throw new Error("A tela de Transações por veículo não abriu.");
}

async function fillPeriod(target, start, end) {
  const filled = await target.evaluate(
    ({ start, end }) => {
      const labels = [...document.querySelectorAll("label, td, th, span, div, p")];
      const inputs = [...document.querySelectorAll("input")].filter((input) => {
        const type = (input.getAttribute("type") || "text").toLowerCase();
        return !["hidden", "checkbox", "radio", "submit", "button"].includes(type);
      });
      const score = (input, pattern) => {
        const blob = `${input.name} ${input.id} ${input.placeholder} ${input.getAttribute("aria-label") || ""}`.toLowerCase();
        if (pattern.test(blob)) return 3;
        const label = labels.find((node) => node.textContent && pattern.test(node.textContent) && node.textContent.length < 40);
        if (label && label.parentElement?.contains(input)) return 2;
        return 0;
      };
      const startInput =
        inputs.find((input) => score(input, /inicial|inicio|início|de\b|start|dtini|data1/) > 0) ??
        inputs.find((input) => /data|dt/i.test(`${input.name} ${input.id}`));
      const endInput =
        inputs.find((input) => input !== startInput && score(input, /final|fim|até|ate|end|dtfim|data2/) > 0) ??
        inputs.filter((input) => input !== startInput && /data|dt/i.test(`${input.name} ${input.id}`))[0];
      if (!startInput || !endInput) return false;
      startInput.value = start;
      endInput.value = end;
      startInput.dispatchEvent(new Event("input", { bubbles: true }));
      endInput.dispatchEvent(new Event("input", { bubbles: true }));
      startInput.dispatchEvent(new Event("change", { bubbles: true }));
      endInput.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    },
    { start, end }
  );
  if (!filled) throw new Error("Não encontrei o período do relatório de abastecimento.");
}

async function clickNamed(target, pattern) {
  const button = target.getByRole("button", { name: pattern }).first();
  if (await button.isVisible().catch(() => false)) {
    await button.click();
    return true;
  }
  const link = target.getByRole("link", { name: pattern }).first();
  if (await link.isVisible().catch(() => false)) {
    await link.click();
    return true;
  }
  const loose = target.locator("button, a, input[type=button], input[type=submit]").filter({ hasText: pattern }).first();
  if (await loose.isVisible().catch(() => false)) {
    await loose.click();
    return true;
  }
  return false;
}

function unzipFirstXlsx(buffer) {
  if (buffer.length < 22 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
    throw new Error("O arquivo baixado não é a planilha de abastecimento.");
  }

  let eocd = -1;
  const min = Math.max(0, buffer.length - 22 - 65535);
  for (let index = buffer.length - 22; index >= min; index--) {
    if (buffer.readUInt32LE(index) === 0x06054b50) {
      eocd = index;
      break;
    }
  }
  if (eocd < 0) throw new Error("O ZIP do Sou Log está incompleto.");

  const entries = buffer.readUInt16LE(eocd + 10);
  let offset = buffer.readUInt32LE(eocd + 16);
  for (let index = 0; index < entries; index++) {
    if (offset + 46 > buffer.length || buffer.readUInt32LE(offset) !== 0x02014b50) break;
    const method = buffer.readUInt16LE(offset + 10);
    const compressed = buffer.readUInt32LE(offset + 20);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer.subarray(offset + 46, offset + 46 + nameLength).toString("utf8");
    offset += 46 + nameLength + extraLength + commentLength;
    if (!/\.xlsx$/i.test(name)) continue;
    if (compressed === 0xffffffff || localOffset === 0xffffffff) {
      throw new Error("O ZIP do Sou Log usa um formato que o Pegasus ainda não lê.");
    }
    const localName = buffer.readUInt16LE(localOffset + 26);
    const localExtra = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localName + localExtra;
    const data = buffer.subarray(dataStart, dataStart + compressed);
    if (data.length !== compressed) throw new Error("O ZIP do Sou Log está incompleto.");
    if (method === 0) return data;
    if (method === 8) return inflateRawSync(data);
    throw new Error("O ZIP do Sou Log usa um formato que o Pegasus ainda não lê.");
  }

  throw new Error("O arquivo baixado não é a planilha de abastecimento.");
}

function workbookRows(buffer) {
  const workbook = XLSX.read(buffer, { type: "buffer", cellDates: true });
  const sheetName = workbook.SheetNames.find((name) => /transa/i.test(name)) ?? workbook.SheetNames[0];
  const sheet = workbook.Sheets[sheetName];
  const rows = XLSX.utils.sheet_to_json(sheet, { defval: null });
  if (!rows.length || !("PLACA" in rows[0]) || !("DATA TRANSACAO" in rows[0])) {
    throw new Error("A planilha baixada não é o relatório de Transações por veículo.");
  }
  return { sheetName, rows };
}

async function mergeAndSave(buffer) {
  const incoming = workbookRows(buffer);
  let previous = [];
  try {
    const current = await readFile(fuelPath);
    previous = workbookRows(current).rows;
  } catch {
    previous = [];
  }
  const byId = new Map();
  for (const row of previous) {
    const id = String(row["CODIGO TRANSACAO"] ?? `${row.PLACA}-${row["DATA TRANSACAO"]}`);
    byId.set(id, row);
  }
  for (const row of incoming.rows) {
    const id = String(row["CODIGO TRANSACAO"] ?? `${row.PLACA}-${row["DATA TRANSACAO"]}`);
    byId.set(id, row);
  }
  const rows = [...byId.values()];
  const sheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, "Transações");
  const output = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });
  const temp = `${fuelPath}.part`;
  await writeFile(temp, output);
  await rename(temp, fuelPath);
  const days = rows
    .map((row) => String(row["DATA TRANSACAO"] ?? ""))
    .filter(Boolean)
    .sort();
  return {
    transactions: rows.length,
    lastStamp: days.at(-1) ?? null
  };
}

function runChromeSession(startDay, endDay) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(
      "powershell",
      [
        "-NoProfile",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        chromeScript,
        "-StartDate",
        brDate(startDay),
        "-EndDate",
        brDate(endDay),
        "-ResultPath",
        chromeResultPath
      ],
      { cwd: root, windowsHide: true }
    );
    let stderr = "";
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("error", reject);
    child.on("close", async (code) => {
      if (code !== 0) {
        const detail = stderr.trim().split(/\r?\n/).filter(Boolean).at(-1) || "A sessão aberta do Sou Log não gerou o relatório.";
        reject(new Error(detail.slice(0, 180)));
        return;
      }
      try {
        const zipPath = (await readFile(chromeResultPath, "utf8")).replace(/^\uFEFF/, "").trim();
        let bytes = await readFile(zipPath);
        let workbook;
        for (let attempt = 0; attempt < 6; attempt++) {
          try {
            workbook = unzipFirstXlsx(bytes);
            break;
          } catch (error) {
            if (attempt === 5) throw error;
            await new Promise((done) => setTimeout(done, 1000));
            bytes = await readFile(zipPath);
          }
        }
        resolvePromise(workbook);
      } catch (error) {
        reject(error);
      }
    });
  });
}

async function downloadReport(page, target, startDay, endDay) {
  await fillPeriod(target, brDate(startDay), brDate(endDay));
  const confirmed = await clickNamed(target, /confirmar filtros|confirmar|consultar|pesquisar/i);
  if (confirmed) await page.waitForTimeout(2000);

  const downloadPromise = page.waitForEvent("download", { timeout: REPORT_WAIT_MS }).catch(() => null);
  const generated =
    (await clickNamed(target, /excel|gerar|exportar|download|baixar/i)) ||
    (await clickNamed(page, /excel|gerar|exportar|download|baixar/i));
  if (!generated) {
    await page.goto(
      "https://legacy-soulog.ticketlog.com.br/GoodManagerSSL/Fuel/FuelRelatorioTransacoesFila.cfm?RequestTimeOut=360",
      { waitUntil: "domcontentloaded", timeout: 45000 }
    );
  }

  await writeStatus({ message: "Aguardando o arquivo de abastecimento" });
  let download = await Promise.race([
    downloadPromise,
    page.waitForTimeout(REPORT_WAIT_MS).then(() => null)
  ]);

  if (!download) {
    const deadline = Date.now() + REPORT_WAIT_MS;
    while (!download && Date.now() < deadline) {
      const queueLink = page.locator("a").filter({ hasText: /RFCV|baixar|download|zip|xlsx/i }).first();
      if (await queueLink.isVisible().catch(() => false)) {
        const pending = page.waitForEvent("download", { timeout: 120000 });
        await queueLink.click();
        download = await pending;
        break;
      }
      await page.waitForTimeout(5000);
      await page.reload({ waitUntil: "domcontentloaded" }).catch(() => {});
    }
  }
  if (!download) throw new Error("O Sou Log não liberou o arquivo de abastecimento.");
  const temp = resolve(importDir, "ticketlog-download.part");
  await download.saveAs(temp);
  const bytes = await readFile(temp);
  await rm(temp, { force: true });
  return unzipFirstXlsx(bytes);
}

async function finishSync(workbook) {
  const saved = await mergeAndSave(workbook);
  const finished = saoPauloParts();
  await writeStatus({
    running: false,
    state: "ok",
    needsOtp: false,
    needsAccess: false,
    configured: true,
    message: "Abastecimentos do Sou Log atualizados",
    finishedAt: Date.now(),
    finishedLabel: finished.label,
    transactions: saved.transactions,
    lastStamp: saved.lastStamp,
    error: null
  });
  console.log("ticketlog-sync ok");
}

async function runPlaywright(access, start, today) {
  await mkdir(profileDir, { recursive: true });
  const context = await chromium.launchPersistentContext(profileDir, {
    headless: true,
    locale: "pt-BR",
    viewport: { width: 1440, height: 900 },
    acceptDownloads: true
  });
  try {
    const page = context.pages()[0] ?? (await context.newPage());
    await login(page, access);
    await writeStatus({ message: "Sessão do Sou Log aberta", needsOtp: false });
    const target = await openReportForm(page);
    try {
      return await downloadReport(page, target, start, today);
    } catch (error) {
      await writeStatus({ message: "Gerando o abastecimento do mês" });
      const monthStart = `${today.slice(0, 7)}-01`;
      const again = await openReportForm(page);
      return await downloadReport(page, again, monthStart, today);
    }
  } finally {
    await rm(otpPath, { force: true });
    await context.close();
  }
}

await loadEnv();
await mkdir(resolve(root, "data/sync"), { recursive: true });
await mkdir(importDir, { recursive: true });
const access = await readAccess();
const today = saoPauloParts().day;
const start = previousMonthStart(today);

await writeStatus({
  configured: true,
  needsAccess: false,
  needsOtp: false,
  running: true,
  state: "running",
  message: "Usando a sessão aberta do Sou Log",
  startedAt: Date.now(),
  finishedAt: null,
  error: null,
  customerCode: CLIENT_CODE
});

try {
  let workbook = null;
  if (process.platform === "win32") {
    try {
      workbook = await runChromeSession(start, today);
    } catch (error) {
      if (!access) throw error;
      await writeStatus({ message: "Entrando no Sou Log" });
    }
  }
  if (!workbook) {
    if (!access) {
      await writeStatus({
        configured: false,
        needsAccess: true,
        running: false,
        state: "idle",
        needsOtp: false,
        message: "Abra o Sou Log+ já conectado, ou informe o acesso, para atualizar os abastecimentos.",
        finishedAt: Date.now()
      });
      process.exit(0);
    }
    await writeStatus({ message: "Entrando no Sou Log" });
    workbook = await runPlaywright(access, start, today);
  }
  await finishSync(workbook);
} catch (error) {
  const message = error instanceof Error ? error.message : "Falha ao atualizar o Sou Log.";
  await writeStatus({
    running: false,
    state: "error",
    needsOtp: false,
    message,
    finishedAt: Date.now(),
    error: message
  });
  console.error(message);
  process.exitCode = 1;
} finally {
  await rm(chromeResultPath, { force: true });
}
