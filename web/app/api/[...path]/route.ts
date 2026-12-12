import { NextRequest, NextResponse } from "next/server";

// Runtime reverse proxy: a single build can run locally or on a Compose network.
// The browser never receives the upstream URL, callback token, cookies or API keys.
const read = /^(?:health|automations|knowledge|stats|crm|outbox|documents|runs(?:\/[a-zA-Z0-9_-]+(?:\/events)?)?)$/;
const write = /^runs(?:\/[a-zA-Z0-9_-]+\/(?:decision|retry))?$/;
const bad = (error: string, status: number) => NextResponse.json({ error }, { status });

async function proxy(request: NextRequest) {
  const post = request.method === "POST";
  const path = request.nextUrl.pathname.slice("/api/".length);
  if (!(post ? write : read).test(path)) return bad("Нет такого маршрута.", 404);
  const origin = request.headers.get("origin");
  if (request.headers.get("sec-fetch-site") === "cross-site" ||
      (origin && (!URL.canParse(origin) || new URL(origin).host !== request.headers.get("host")))) {
    return bad("Откройте приложение в том же окне и повторите.", 403);
  }
  let body: string | undefined;
  if (post) {
    if (request.headers.get("content-type")?.split(";")[0] !== "application/json") {
      return bad("Нужен формат JSON.", 415);
    }
    const limit = 256 * 1024;
    if (Number(request.headers.get("content-length")) > limit) return bad("Запрос слишком большой.", 413);
    const reader = request.body?.getReader();
    if (!reader) return bad("Пустой запрос.", 400);
    let bytes = 0;
    const decoder = new TextDecoder();
    body = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) {
        await reader.cancel();
        return bad("Запрос слишком большой.", 413);
      }
      body += decoder.decode(value, { stream: true });
    }
    body += decoder.decode();
  }
  try {
    const target = new URL("/api/" + path, process.env.HUB_API_URL || "http://127.0.0.1:4310");
    const limit = request.nextUrl.searchParams.get("limit");
    if (path === "runs" && !post && limit && /^\d{1,3}$/.test(limit)) target.searchParams.set("limit", limit);
    if (path === "runs" && !post) {
      const offset = request.nextUrl.searchParams.get("offset");
      const status = request.nextUrl.searchParams.get("status");
      if (offset && /^\d{1,9}$/.test(offset)) target.searchParams.set("offset", offset);
      if (status && /^[a-z_]{1,24}$/.test(status)) target.searchParams.set("status", status);
    }
    const response = await fetch(target, {
      method: request.method, cache: "no-store", redirect: "error", body,
      headers: { "content-type": "application/json" },
      signal: AbortSignal.timeout(post ? 120_000 : 10_000),
    });
    if (!response.headers.get("content-type")?.includes("application/json")) {
      return bad("Сервис не вернул JSON. Проверьте адрес API.", 502);
    }
    return new Response(response.body, {
      status: response.status,
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
    });
  } catch {
    return bad("Нет ответа от API. Проверьте запуск сервера и обновите историю.", 502);
  }
}

export { proxy as GET, proxy as POST };
