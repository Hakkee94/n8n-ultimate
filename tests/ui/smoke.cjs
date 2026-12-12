"use strict";

// Optional UI acceptance check. No real n8n instance, database, model, or inbox.
const { chromium } = require("playwright");
const { spawn } = require("node:child_process");
const { existsSync } = require("node:fs");
const { resolve } = require("node:path");
const { createServer } = require("node:net");
const { setTimeout: wait } = require("node:timers/promises");
const assert = require("node:assert/strict");

const root = resolve(__dirname, "../..");
const webDir = resolve(root, "web");
const nextBin = resolve(webDir, "node_modules/next/dist/bin/next");
const children = [];
const host = "127.0.0.1";
const screens = ["overview", "automations", "agents", "executions", "analytics", "knowledge",
  "integrations", "architecture", "learning", "learning/glossary", "settings"];
const widths = [320, 375, 393, 660, 768, 820, 1024, 1060, 1280, 1440];

function reserve() {
  return new Promise((ok, fail) => {
    const server = createServer();
    server.once("error", fail);
    server.listen(0, host, () => {
      const port = server.address().port;
      server.close(() => ok(port));
    });
  });
}

function start(cwd, args, extra) {
  const child = spawn(process.execPath, args, {
    cwd, stdio: ["ignore", "ignore", "inherit"],
    env: { ...process.env, NODE_ENV: "production", HUB_ENGINE: "demo", AI_MODE: "demo",
      DB_PATH: ":memory:", HUB_HOST: host, ALLOW_PAID_AI: "false", RESEARCH_LIVE: "false",
      OPENAI_API_KEY: "", HUB_WEBHOOK_SECRET: "", NEXT_TELEMETRY_DISABLED: "1", ...extra },
  });
  children.push(child);
  return child;
}

async function ready(base, child) {
  for (let retry = 0; retry < 100; retry++) {
    assert.equal(child.exitCode, null, "Local service stopped before startup");
    try {
      const response = await fetch(base + "/api/health", { signal: AbortSignal.timeout(1000) });
      if (response.ok) {
        const { engine, aiMode } = await response.json();
        if (engine === "demo" && aiMode === "demo") return;
      }
    } catch { /* Listening socket is not ready yet. */ }
    await wait(150);
  }
  throw new Error("Demo health check timed out: " + base);
}

async function check(page, base) {
  const errors = [];
  const dialog = page.locator("dialog[open]");
  const button = name => dialog.getByRole("button", { name, exact: true });
  const clickRun = async () => {
    await button("Запустить").click();
    await dialog.getByText("Детали запуска", { exact: true }).waitFor();
  };
  const setWidth = width => page.setViewportSize({ width, height: 852 });
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", e => { if (e.type() === "error") errors.push(e.text().slice(0, 260)); });
  page.setDefaultTimeout(10_000);
  await page.goto(base, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  await setWidth(393);
  await page.getByText("Открыть пример", { exact: true }).click();
  await clickRun();
  assert.match(await dialog.locator(".source p").innerText(), /14 календарных дней/);
  await page.keyboard.press("Escape");
  await page.getByLabel("Открыть меню").click();
  await dialog.getByText("Автоматизации", { exact: true }).click();
  await setWidth(1366);

  const names = ["AI Customer Support", "AI Sales Assistant", "AI Document Processing",
    "AI Research Agent", "AI Email Assistant", "AI Workflow Monitor", "AI Email Assistant"];
  for (const [i, name] of names.entries()) {
    const item = page.locator("article").filter({ hasText: name });
    await item.getByRole("button", { name: "Запустить", exact: true }).click();
    if (name === "AI Document Processing") {
      await dialog.locator("input[type=file]").setInputFiles({
        name: "check.txt", mimeType: "text/plain",
        buffer: Buffer.from("Счёт № INV-9091 от 11.12.2026\nПоставщик: ООО «Тест»\nИтого: 15 000 ₽"),
      });
      await dialog.getByText("check.txt").waitFor();
    }
    await clickRun();
    const isMail = name === "AI Email Assistant";
    assert.equal(await dialog.locator(".tag").innerText(), isMail ? "На проверке" : "Готово", name);
    if (name === "AI Document Processing") assert.match(await dialog.innerText(), /INV-9091/);
    if (isMail && i < names.length - 1) {
      await button("Одобрить").click();
      await dialog.getByText("Одобрено", { exact: true }).waitFor();
      assert.match(await dialog.innerText(), /Решение сохранено локально/);
      assert.doesNotMatch(await dialog.innerText(), /Нужна проверка перед/);
    }
    await button("Закрыть").click();
  }

  await page.getByLabel("Тёмная тема").click();
  assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
  for (const chapter of screens) {
    await page.goto(base + "/#" + chapter);
    await page.locator('.sidebar a[aria-current="page"][href="#' + chapter.split("/")[0] + '"]').waitFor({ state: "attached" });
    if (chapter === "architecture") {
      await page.locator(".branches button").first().click();
      assert.equal(await page.locator(".node-body h2").innerText(), "Validate envelope");
    }
    if (chapter === "learning/glossary") await page.locator(".glossary").waitFor();
    for (const width of widths) {
      await setWidth(width);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const excess = await page.evaluate(() => document.body.scrollWidth - innerWidth);
      assert.ok(excess <= 1, chapter + " overflows at " + width + "px by " + excess + "px");
    }
  }

  // Verify that an unresolved request older than the most recent 100 records is reachable.
  for (let n = 0; n < 101; n++) {
    const response = await fetch(base + "/api/runs", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ workflowId: "support", input: { text: "Как вернуть товар?" } }),
    });
    assert.equal(response.ok, true);
    await response.body?.cancel();
  }
  await page.goto(base + "/#executions/pending_approval");
  await page.reload({ waitUntil: "networkidle" });
  assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
  await page.locator(".run-line .tag").first().waitFor();
  assert.equal(await page.locator(".run-line .tag").count(), 1);
  await page.locator("button.run-line").first().click();
  await button("Отклонить").click();
  await dialog.getByText("Отклонено", { exact: true }).waitFor();
  assert.doesNotMatch(await dialog.innerText(), /Нужна проверка перед/);
  assert.deepEqual(errors, []);
  console.log("PASS demo UI: 6 workflows, 14-day citation, TXT file, approve/reject, old pending item, architecture, persisted theme, " +
    screens.length + " views × " + widths.length + " widths; no console errors");
}

async function main() {
  assert.ok(existsSync(resolve(webDir, ".next/BUILD_ID")), "Build the web app first: npm --prefix web run build");
  const port = await reserve();
  const api = "http://" + host + ":" + port;
  const backend = start(root, ["server/index.mjs"], { PORT: String(port) });
  await ready(api, backend);
  const webPort = await reserve();
  const base = "http://" + host + ":" + webPort;
  const web = start(webDir, [nextBin, "start", "-H", host, "-p", String(webPort)], { HUB_API_URL: api });
  await ready(base, web);
  const browser = await chromium.launch({ executablePath: process.env.HUB_TEST_CHROMIUM || undefined, headless: true });
  try {
    await check(await browser.newPage({ locale: "ru-RU", reducedMotion: "reduce" }), base);
  } finally { await browser.close(); }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => {
  for (const child of children.reverse()) if (child.exitCode === null) child.kill();
});
