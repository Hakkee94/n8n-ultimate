import { createHmac, timingSafeEqual } from 'node:crypto';
import { automations } from './catalog.mjs';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const isObject = x => x !== null && typeof x === 'object' && !Array.isArray(x);

export function onlyKeys(o, allowed) {
  if (!isObject(o) || Object.keys(o).some(k => !allowed.includes(k))) {
    throw new HttpError(400, 'Неизвестные поля или неверная структура запроса.');
  }
}

// User input never determines an outbound destination. Base URLs come from deployment config.
export function baseUrl(value, allowed, secure = false) {
  const u = new URL(value);
  if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password || u.search || u.hash
    || (secure && u.protocol !== 'https:') || (allowed && !allowed.includes(u.hostname))) {
    throw new Error('Недопустимый адрес интеграции.');
  }
  return u.href.replace(/\/+$/, '');
}

export const localHosts = ['localhost', '127.0.0.1', '[::1]'];

export function configuration(env = process.env) {
  const engine = env.HUB_ENGINE || 'n8n';
  const aiMode = env.AI_MODE || 'demo';
  if (!['demo', 'n8n'].includes(engine)) throw new Error('HUB_ENGINE must be demo or n8n');
  if (!['demo', 'ollama', 'openai'].includes(aiMode)) throw new Error('AI_MODE must be demo, ollama or openai');

  const secret = env.HUB_WEBHOOK_SECRET || '';
  if (engine === 'n8n' && !/^[\x21-\x7e]{32,256}$/.test(secret)) {
    throw new Error('Set a random HUB_WEBHOOK_SECRET (32-256 ASCII characters) or choose HUB_ENGINE=demo.');
  }
  const port = Number(env.PORT || 4310);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT');
  const model = env.AI_MODEL?.trim() || '';
  const key = env.OPENAI_API_KEY?.trim() || '';
  // A local Ollama HTTP listener may proxy a cloud model. Reject explicit
  // cloud IDs; server-side OLLAMA_NO_CLOUD=1 is still needed for a hard boundary.
  const cloudAlias = aiMode === 'ollama' && /(?:^|[-:/])cloud(?:[-:/]|$)/i.test(model);
  const aiReady = aiMode === 'demo' || Boolean(model && !cloudAlias && (
    aiMode === 'ollama' || (env.ALLOW_PAID_AI === 'true' && key)
  ));
  return {
    port,
    host: env.HUB_HOST || '127.0.0.1',
    dbPath: env.DB_PATH || './data/hub.sqlite',
    engine,
    secret,
    n8nBase: baseUrl(env.N8N_BASE_URL || 'http://127.0.0.1:5678', [...localHosts, 'n8n']),
    webhookTimeout: 45_000,
    aiMode,
    aiReady,
    cloudAlias,
    model,
    key: aiMode === 'openai' ? key : '',
    aiBase: aiMode === 'ollama'
      ? baseUrl(env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434/v1', [...localHosts, 'host.docker.internal', 'ollama'])
      : baseUrl(env.OPENAI_BASE_URL || 'https://api.openai.com/v1', undefined, true),
    aiTimeout: 20_000,
    researchLive: env.RESEARCH_LIVE === 'true',
  };
}

// n8n stores inbound execution metadata transiently. Never send the root
// secret. Independently derive JWT and callback keys with domain separation.
const derive = (secret, label) => createHmac('sha256', secret).update(label).digest('hex');
const encoded = data => Buffer.from(JSON.stringify(data)).toString('base64url');

export function callbackKey(secret) {
  return derive(secret, 'ultimate-webhook/callback/v1');
}

export function webhookToken(secret, runId, workflowId, iat = Math.floor(Date.now() / 1000)) {
  const header = encoded({ alg: 'HS256', typ: 'JWT' });
  const payload = encoded({ runId, workflowId, iat, exp: iat + 60 });
  const message = header + '.' + payload;
  const key = derive(secret, 'ultimate-webhook/jwt/v1');
  return message + '.' + createHmac('sha256', key).update(message).digest('base64url');
}

export function validSecret(expected, received) {
  if (!expected || typeof received !== 'string') return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(received);
  return a.length === b.length && timingSafeEqual(a, b);
}

const fields = { text: 32_000, title: 240, email: 254, mimeType: 100, fileName: 255 };
const plainTypes = ['text/plain', 'text/markdown', 'text/csv', 'application/json'];

export function normalizeRequest(body) {
  onlyKeys(body, ['workflowId', 'input', 'idempotencyKey']);
  const { workflowId, input, idempotencyKey } = body;
  if (!automations.some(item => item.id === workflowId)) {
    throw new HttpError(400, 'Нет такой автоматизации.');
  }
  if (idempotencyKey !== undefined && (typeof idempotencyKey !== 'string'
    || !/^[A-Za-z0-9._:-]{1,128}$/.test(idempotencyKey))) {
    throw new HttpError(400, 'Некорректный ключ идемпотентности.');
  }
  onlyKeys(input, Object.keys(fields));
  const result = {};
  for (const [k, max] of Object.entries(fields)) {
    const value = input[k];
    if (value === undefined) continue;
    if (typeof value !== 'string' || value.length > max || !value.isWellFormed()
      || (k === 'text' ? /[\0\u0001-\u0008\u000b\u000c\u000e-\u001f]/ : /[\0-\u001f]/).test(value)) {
      throw new HttpError(400, 'Поле ' + k + ': ожидается строка до ' + max + ' символов без бинарных данных.');
    }
    const clean = value.trim();
    if (clean) result[k] = clean;
  }
  if (!result.text) throw new HttpError(400, 'Добавьте текст для обработки.');
  if (result.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result.email)) {
    throw new HttpError(400, 'Проверьте адрес электронной почты.');
  }
  if (result.fileName && (!/\.(txt|md|csv|json)$/i.test(result.fileName) || /[/\\]/.test(result.fileName))) {
    throw new HttpError(415, 'Разрешены только текстовые файлы .txt, .md, .csv, .json.');
  }
  if (result.mimeType && !plainTypes.includes(result.mimeType.split(';')[0].trim().toLowerCase())) {
    throw new HttpError(415, 'Загрузите текст в формате TXT, Markdown, CSV или JSON.');
  }
  return { workflowId, input: result, idempotencyKey };
}

export function routeFor(workflowId, input) {
  if (workflowId !== 'support') return workflowId;
  return /срочн|немедлен|критич|двойн[а-яё]* списан|дважды|блокиров|потер[яе]л[аи]? доступ|urgent|critical|charged twice|double charge|locked out/i
    .test(input.text) ? 'priority' : 'standard';
}

// Bound both request bodies and untrusted upstream responses, including chunked ones.
export async function readJson(stream, maxBytes = 256 * 1024) {
  let total = 0;
  const chunks = [];
  if (!stream) throw new HttpError(400, 'Пустой ответ.');
  for await (const chunk of stream) {
    total += chunk.byteLength;
    if (total > maxBytes) throw new HttpError(413, 'Превышен размер тела запроса.');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
  } catch {
    throw new HttpError(400, 'Ожидается корректный JSON в UTF-8.');
  }
}
