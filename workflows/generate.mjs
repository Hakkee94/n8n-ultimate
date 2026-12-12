/**
 * Deterministic, reviewable exports of native n8n nodes. No code nodes, environment
 * expressions, community plugins, npm dependencies or model keys are needed in n8n.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const credential = { id: 'uaHeader00000001', name: 'Ultimate • Hub header' };
export const jwtCredential = { id: 'uaJwt00000000001', name: 'Ultimate • Webhook signature' };
export const localOrigin = 'http://127.0.0.1:4310';
export const flows = {
  support:   ['uaSupport0000001', 'AI Customer Support', 'Поиск по базе знаний и подготовка ответа. Срочные запросы передаются человеку.'],
  sales:     ['uaSales000000001', 'AI Sales Assistant', 'Данные лида, оценка и черновик ответа для локальной CRM.'],
  documents: ['uaDocuments00001', 'AI Document Processing', 'Извлечение полей и проверка расхождений в документе.'],
  research:  ['uaResearch000001', 'AI Research Agent', 'Факты, гипотезы и ссылки из разрешённых источников.'],
  email:     ['uaEmail000000001', 'AI Email Assistant', 'Задачи и черновик; решение всегда принимает человек в Hub.'],
  monitor:   ['uaMonitor0000001', 'AI Workflow Monitor', 'Анализ журнала и рекомендации без автоматического повтора действий.'],
};

// Fixed-length, bounded rules: never evaluate user input as an expression or URL.
const urgent = /срочн|немедлен|критич|двойн[а-яё]* списан|дважды|блокиров|потер[яе]л[аи]? доступ|urgent|critical|charged twice|double charge|locked out/i;
const runId = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const optional = { title: 240, email: 254, mimeType: 100, fileName: 255 };
const policy = {
  support: 'Без проверки оператора допустим только несрочный ответ с дословной выдержкой из одного источника.',
  sales: 'Сверяем балл лида с суммой четырёх сигналов и диапазоном 0–100.',
  documents: 'Если счёт помечен корректным, проверим положительную сумму и наличие валюты.',
  research: 'У каждого факта должны совпасть ID источника и дословная выдержка.',
  email: 'Задачи должны быть цитатами из письма. Черновик нельзя выпускать без проверки.',
  monitor: 'Счётчик запусков не может быть отрицательным, каждому инциденту нужна рекомендация.',
};
const rec = key => `(${key} !== null && typeof ${key} === 'object' && !Array.isArray(${key}))`;
const and = checks => `!!(\n  ${checks.join(' &&\n  ')}\n)`;

function validateRequest(slug) {
  const b = '$json.body', i = b + '.input';
  return and([
    rec(b),
    rec('$json.jwtPayload'),
    '$json.jwtPayload.runId === $json.body.runId',
    '$json.jwtPayload.workflowId === $json.body.workflowId',
    'Number.isInteger($json.jwtPayload.iat)', 'Number.isInteger($json.jwtPayload.exp)',
    '$json.jwtPayload.exp === $json.jwtPayload.iat + 60',
    `${b}.workflowId === '${slug}'`,
    `typeof ${b}.runId === 'string'`, `${runId}.test(${b}.runId)`,
    rec(i),
    `typeof ${i}.text === 'string'`, `${i}.text.length <= 32000`, `${i}.text.trim().length > 0`,
    `Object.keys(${i}).every(k => ${JSON.stringify(['text', ...Object.keys(optional)])}.includes(k))`,
    ...Object.entries(optional).map(([field, max]) =>
      `(${i}.${field} === undefined || (typeof ${i}.${field} === 'string' && ${i}.${field}.length <= ${max}))`),
  ]);
}

// Validate domain results independently of the model. Never emit a success
// response for a malformed payload, even when the upstream HTTP status is 200.
function validateResult(slug) {
  const out = '$json.body.output';
  const incoming = "$('Receive request').first().json.body.input.text";
  const signals = out + '.lead.signals';
  const string = name => `typeof ${out}.${name} === 'string'`;
  const bool = name => `typeof ${out}.${name} === 'boolean'`;
  const array = name => `Array.isArray(${out}.${name})`;
  const fields = {
    support: [
      string('priority'), string('draft'), array('sources'), bool('escalated'),
      `($json.body.needsApproval || (!${out}.escalated && !${urgent}.test(${incoming}) && ` +
      `${out}.sources.length === 1 && ${out}.sources[0] && ` +
      `typeof ${out}.sources[0].excerpt === 'string' && ${out}.sources[0].excerpt.trim().length > 0 && ` +
      `${out}.draft.includes(${out}.sources[0].excerpt)))`,
    ],
    sales: [
      rec(out + '.lead'), rec(signals), string('draft'),
      `Number.isInteger(${out}.lead.score)`, `${out}.lead.score >= 0`, `${out}.lead.score <= 100`,
      `${out}.lead.score === ${signals}.contact + ${signals}.company + ${signals}.budget + ${signals}.timeline`,
    ],
    documents: [
      string('documentType'), rec(out + '.fields'), bool('valid'), array('issues'),
      `${out}.valid === (${out}.issues.length === 0)`,
      `(!${out}.valid || ${out}.documentType !== 'invoice' || (Number.isFinite(${out}.fields.amount) && ` +
      `${out}.fields.amount > 0 && ['RUB','USD','EUR'].includes(${out}.fields.currency)))`,
    ],
    research: [
      array('facts'), array('assumptions'), array('sources'),
      `${out}.facts.every(f => f && typeof f.text === 'string' && f.text.trim().length > 0 && ` +
      `typeof f.sourceId === 'string' && f.sourceId.length > 0 && ` +
      `${out}.sources.some(s => s && s.id === f.sourceId && s.excerpt === f.text))`,
    ],
    email: [
      string('category'), string('draft'), array('tasks'), '$json.body.needsApproval === true',
      `${out}.tasks.every(t => typeof t === 'string' && t.trim().length > 0 && ${incoming}.includes(t))`,
    ],
    monitor: [
      rec(out + '.stats'), `Number.isInteger(${out}.stats.total)`, `${out}.stats.total >= 0`, array('incidents'),
      `${out}.incidents.every(i => i && typeof i.recommendation === 'string' && i.recommendation.length > 0)`,
    ],
  };
  return and([
    '$json.statusCode === 200', rec('$json.body'), rec(out), string('summary'),
    rec(out + '.ai'), string('ai.mode'), "typeof $json.body.needsApproval === 'boolean'",
    '($json.body.steps === undefined || Array.isArray($json.body.steps))', ...fields[slug],
  ]);
}

function uuid(seed) {
  // Stable IDs keep diffs small and preserve node identity on reimport.
  const hex = createHash('sha256').update('n8n-ultimate/' + seed).digest('hex');
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-4${hex.slice(13,16)}-a${hex.slice(17,20)}-${hex.slice(20,32)}`;
}

export function build(slug) {
  const [id, title, description] = flows[slug];
  const nodes = [], connections = {};
  const auth = { credentials: { httpHeaderAuth: credential } };
  const expression = code => `={{ ${code} }}`;
  function node(name, type, typeVersion, position, parameters, notes, options = {}) {
    nodes.push({
      id: uuid(slug + '/' + name), name, type: 'n8n-nodes-base.' + type,
      typeVersion, position, parameters, notes, ...options,
    });
  }
  function link(name, ...targets) {
    connections[name] = { main: targets.map(target => [{ node: target, type: 'main', index: 0 }]) };
  }
  function check(name, x, predicate, yes, no, note) {
    node(name, 'if', 2.4, [x, 0], {
      conditions: {
        options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 4 },
        conditions: [{
          id: uuid(slug + '/' + name + '/guard'), leftValue: expression(predicate), rightValue: '',
          operator: { type: 'boolean', operation: 'true', singleValue: true },
        }],
        combinator: 'and',
      },
      options: {},
    }, note);
    link(name, yes, no);
  }
  function task(name, route, y) {
    const fields = [
      ['runId', 'string', expression('$json.body.runId')],
      ['workflowId', 'string', slug],
      ['input', 'object', expression('$json.body.input')],
      ['context', 'object', expression(`{ route: '${route}' }`)],
    ];
    node(name, 'set', 3.5, [580, y], {
      mode: 'manual', includeOtherFields: false,
      assignments: { assignments: fields.map(([field, type, value]) => ({
        id: uuid(slug + '/' + name + '/' + field), name: field, type, value,
      })) },
      options: {},
    }, `Маршрут: ${route}. Не пересылаем заголовки, входящий context и URL. Оригинальный input сверяется с журналом Hub.`);
    link(name, 'Process task');
  }
  function respond(name, position, status, stage, error, notes) {
    node(name, 'respondToWebhook', 1.5, position, {
      respondWith: 'json',
      responseBody: error ? JSON.stringify({ error }) : expression('$json.body'),
      options: {
        responseCode: status,
        responseHeaders: { entries: [
          { name: 'Cache-Control', value: 'no-store' },
          { name: 'X-Hub-Stage', value: stage },
        ] },
      },
    }, notes);
  }

  node('Receive request', 'webhook', 2.2, [-200, 0], {
    httpMethod: 'POST', path: 'ultimate-' + slug, authentication: 'jwtAuth',
    responseMode: 'responseNode', options: {},
  }, description, { webhookId: uuid(slug + '/webhook'), credentials: { jwtAuth: jwtCredential } });
  link('Receive request', 'Validate envelope');
  check('Validate envelope', 60, validateRequest(slug),
    slug === 'support' ? 'Priority case?' : 'Prepare task', 'Invalid request',
    'Сверяем подписанный JWT с ID запуска и типом операции. Проверяем размер полей до обращения к сервису.');
  respond('Invalid request', [310, 340], 400, 'rejected', 'Invalid workflow request',
    'Отказ до обращения к модели. Не отражаем содержимое запроса.');
  if (slug === 'support') {
    check('Priority case?', 320, `${urgent}.test($json.body.input.text)`, 'Route priority', 'Route standard',
      'Срочные обращения, повторное списание или блокировка требуют проверки независимо от прогноза модели.');
    task('Route priority', 'priority', -140);
    task('Route standard', 'standard', 100);
  } else {
    task('Prepare task', slug, 0);
  }
  node('Process task', 'httpRequest', 4.5, [840, 0], {
    method: 'POST', url: localOrigin + '/internal/process',
    authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth',
    sendBody: true, contentType: 'json', specifyBody: 'json', jsonBody: expression('$json'),
    options: {
      timeout: 35000, redirect: { redirect: { followRedirects: false } },
      response: { response: { fullResponse: true, responseFormat: 'json' } },
    },
  }, description + ' Один POST без повтора: после тайм-аута состояние операции может быть неизвестно.',
  { ...auth, onError: 'continueErrorOutput', retryOnFail: false });
  link('Process task', 'Validate result', 'Task unavailable');
  respond('Task unavailable', [1090, 340], 502, 'failed', 'Task service unavailable',
    'Сбой HTTP или тайм-аут. Не передаём тело внутренней ошибки и заголовки.');
  check('Validate result', 1100, validateResult(slug), 'Needs approval?', 'Invalid result',
    policy[slug]);
  respond('Invalid result', [1360, 340], 502, 'failed', 'Invalid task result',
    'Ответ не соответствует контракту. Не возвращаем непроверенные данные.');
  check('Needs approval?', 1360, '$json.body.needsApproval', 'Return for review', 'Return result',
    'Hub сохраняет состояние и решение оператора. n8n не держит HTTP-соединение до решения.');
  respond('Return for review', [1620, -140], 200, 'pending_approval', null,
    'Требуется решение в Hub. Никакой отправки во внешнюю систему.');
  respond('Return result', [1620, 140], 200, 'succeeded', null,
    'Возвращаем только проверенное тело, без служебных заголовков.');
  return {
    id, name: 'Ultimate • ' + title, active: false, nodes, connections,
    settings: {
      executionOrder: 'v1', saveDataErrorExecution: 'none', saveDataSuccessExecution: 'none',
      saveManualExecutions: false, saveExecutionProgress: false,
    },
  };
}

if (import.meta.main ?? (process.argv[1] === fileURLToPath(import.meta.url))) {
  mkdirSync(new URL('./exports/', import.meta.url), { recursive: true });
  for (const slug of Object.keys(flows)) {
    writeFileSync(new URL(`./exports/${slug}.json`, import.meta.url), JSON.stringify(build(slug), null, 2) + '\n');
  }
}
