import { automations, guides, references } from './catalog.mjs';
import { infer, enumeration, priority, string, stringList, suspicious } from './model.mjs';
import { readJson, routeFor } from './contract.mjs';
import { documents, sales } from './extraction.mjs';

const normalize = text => text.toLowerCase().replaceAll('ё', 'е').replace(/\s+/gu, ' ');

// Small-corpus lexical retrieval. Each short article is already an atomic chunk.
// Prefer a refusal to an answer with an unrelated citation.
export function retrieve(text, db) {
  const q = normalize(text);
  if (/сколько стоит|стоимост|цен[ауые]|скидк|сделай возврат|оформи(?:те)? возврат|how much|pricing/.test(q)) return [];
  // The shipping article only describes Moscow timelines and tracking. A lexical
  // match on «доставка» alone is not evidence for other regions or changing an order.
  if (/достав|привез|shipping|delivery/.test(q)) {
    if (/поменя|измен|адрес|перенос|перенест|отмен|рассроч|самовывоз|cancel|address|reschedule/.test(q)) return [];
    const destination = /(?:достав\p{L}*|привез\p{L}*|заказ\p{L}*|shipping|delivery)\s+(?:в|до|по|to)\s+([\p{L}-]+)/u.exec(q)?.[1];
    if (destination && !/^(?:москв[ауыeе]?|moscow|срок|течение|рабочие|выходные)$/.test(destination)) return [];
  }
  const matches = db.knowledge().map(row => {
    const guide = guides.find(g => g.id === row.id);
    const score = guide?.terms.filter(term => q.includes(normalize(term))).length || 0;
    return { ...row, score, intent: guide?.intent };
  }).filter(g => g.score > 0).sort((a, b) => b.score - a.score);
  if (matches.some(g => g.id === 'refund')) return matches.filter(g => g.id !== 'returns').slice(0, 3);
  return matches.slice(0, 3);
}

async function support(input, config, flagged, db, route) {
  const articles = flagged ? [] : retrieve(input.text, db);
  const hits = articles.map(({ id, title, text }) => ({ id, title, excerpt: text }));
  const { ai, value } = await infer(config, {
    flagged, data: { text: input.text.slice(0, 4000), candidates: hits },
    instruction: 'Выбери ID только если статья отвечает на вопрос целиком; иначе none. Платёжный спор, срочная жалоба или риск для аккаунта: high.',
    properties: { sourceId: enumeration('none', ...articles.map(a => a.id)), priority },
    accept: v => v.sourceId === 'none' || articles.some(a => a.id === v.sourceId),
  });
  const selected = value ? articles.find(a => a.id === value.sourceId) : articles[0];
  const urgent = flagged || route === 'priority' || value?.priority === 'high'
    || articles.some(g => g.id === 'payment') || /жалоб|угроз|мошеннич|fraud|complaint/i.test(input.text);
  const ambiguous = articles.length > 1;
  const escalated = !selected || urgent || ambiguous || Boolean(ai.fallback);
  // A response cannot introduce a new amount/deadline. Its factual part is the cited text itself.
  const draft = selected && !ambiguous
    ? 'Здравствуйте! ' + selected.text
    : 'Здравствуйте! Для точного ответа нужно уточнение у специалиста. Пожалуйста, не присылайте пароль или данные карты.';
  return { needsApproval: escalated, output: {
    summary: escalated ? 'Нужна проверка сотрудника.' : 'Ответ подготовлен по статье «' + selected.title + '».',
    ai, topic: selected?.title || 'Другое', intent: selected?.intent || 'Уточнить запрос',
    priority: urgent ? 'high' : 'normal', draft, escalated,
    sources: ambiguous ? hits : hits.filter(a => a.id === selected?.id),
  } };
}

async function email(input, config, flagged) {
  const text = input.text;
  const subject = (input.title || '') + '\n' + text;
  const category = /сч[её]т|плат[её]ж|оплат|invoice|billing/i.test(subject) ? 'billing'
    : /предложен|цен[ауые]|демо|купить|продаж|quote|pricing/i.test(subject) ? 'sales'
      : /ошибк|поддерж|не работает|error|support/i.test(subject) ? 'support' : 'other';
  const tasks = text.split(/(?<=[.!?;])\s+|\n+/gu).map(s => s.trim())
    .filter(s => /пришл|отправ|подтверд|прошу|нужно|провер|уточн|ответ|подготов|сообщ|согласу|перезвон|please|send|confirm|\?/i.test(s))
    .slice(0, 6).map(s => s.slice(0, 400));
  const { ai, value } = await infer(config, {
    flagged, data: { title: input.title || '', text: text.slice(0, 5000) },
    instruction: 'Классифицируй письмо, скопируй точные короткие фрагменты с поручениями и предложи вежливый ответ на русском. Без ссылок, сроков, обещаний и утверждений о выполненных действиях.',
    properties: { category: enumeration('billing', 'sales', 'support', 'other'), priority, tasks: stringList, draft: string },
    accept: v => v.tasks.every(s => s.trim().length && s.length <= 400 && text.includes(s))
      && v.draft.trim().length >= 10 && !/https?:|@|www\.|\d|парол|секрет|password|token|переведите|вышлите код/i.test(v.draft),
  });
  const urgent = flagged || /срочн|urgent|сегодня|дедлайн|немедлен|asap|today/i.test(subject) || value?.priority === 'high';
  const type = value?.category || category;
  const responses = {
    sales: 'Спасибо за интерес! Уточните, пожалуйста, объём работ и удобное время для обсуждения.',
    billing: 'Спасибо за обращение! Уточните, пожалуйста, номер счёта для сверки. Не присылайте данные карты.',
    support: 'Спасибо за сообщение. Уточните, пожалуйста, при каком действии возникает проблема.',
    other: 'Спасибо за письмо. Для точного ответа нужно уточнить детали у коллег.',
  };
  return { needsApproval: true, output: {
    summary: flagged ? 'Проверьте письмо: обнаружена подозрительная инструкция.' : 'Черновик готов. Нужна проверка перед добавлением в локальную очередь.',
    ai, category: type, priority: urgent ? 'high' : 'normal', tasks: value?.tasks ?? tasks,
    draft: value?.draft || 'Здравствуйте! ' + responses[type],
  } };
}

// Public metadata is selected from a hardcoded allowlist. No URLs, auth data or
// search text from the request are forwarded. No network access by default.
async function packageSource(text, config) {
  if (!config.researchLive) return {};
  const name = /\bn8n\b/i.test(text) ? 'n8n' : /\breact\b/i.test(text) ? 'react' : /\bnext(?:\.js)?\b/i.test(text) ? 'next' : null;
  if (!name) return {};
  const url = 'https://registry.npmjs.org/' + name + '/latest';
  try {
    const response = await (config.fetch || fetch)(url, { signal: AbortSignal.timeout(3500), redirect: 'error' });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error('npm_unavailable');
    }
    const meta = await readJson(response.body, 512 * 1024);
    if (meta.name !== name || !/^\d{1,6}\.\d{1,6}\.\d{1,6}(?:-[a-zA-Z0-9.-]{1,60})?$/.test(meta.version)) {
      throw new Error('unexpected_metadata');
    }
    return { live: { id: 'npm-' + name, title: 'npm · ' + name, url,
      excerpt: 'На момент запроса тег latest пакета ' + name + ' указывает на ' + meta.version + '.', fetchedAt: new Date().toISOString() } };
  } catch {
    return { warning: 'Реестр npm недоступен или вернул неподходящие данные. Живая версия не подтверждена.' };
  }
}

async function research(input, config, flagged) {
  const { live, warning } = flagged ? {} : await packageSource(input.text, config);
  const sources = flagged ? [] : references.filter(ref => ref.match.test(input.text))
    .map(({ id, title, url, excerpt }) => ({ id, title, url, excerpt }));
  if (live) sources.unshift(live);
  const facts = sources.map(s => ({ text: s.excerpt, sourceId: s.id }));
  const { ai, value } = sources.length || flagged ? await infer(config, {
    flagged, data: { task: input.text.slice(0, 3000), facts },
    instruction: 'Предложи на русском одну краткую проверяемую гипотезу, связанную с доступными фактами, без ссылок и чисел. Не выдавай её за факт.',
    properties: { hypothesis: string },
    accept: v => v.hypothesis.trim().length > 8 && !/https?:|www\.|@|\d/.test(v.hypothesis.replaceAll('n8n', '')),
  }) : { ai: { mode: 'demo' }, value: null };
  const proposal = sources.some(s => s.id === 'sqlite-conflict')
    ? 'Единый ключ события и ограничение уникальности могут предотвратить дубли. Проверьте два одновременных запуска с одним ключом.'
    : sources.some(s => s.id === 'n8n-webhook')
      ? 'Отдельные ветки для успешного ответа и ошибки могут упростить контроль статуса. Проверьте оба пути.'
      : sources.some(s => /json/.test(s.id))
        ? 'Сверка с исходным текстом после проверки схемы может снизить число недостоверных полей.'
        : null;
  return { needsApproval: false, output: {
    summary: facts.length ? 'Проверяемых выдержек: ' + facts.length + '. ' + (live ? 'Версия получена из npm.' : 'Использован локальный справочник.')
      : 'Нет подходящих разрешённых источников. Неподтверждённые факты не добавлены.',
    ai, facts, assumptions: [value?.hypothesis || proposal].filter(Boolean), sources,
    ...(warning ? { warning } : {}),
  } };
}

function monitor(db) {
  const stats = db.stats();
  const incidents = db.incidents().map(item => {
    const recommendation = /401|403|доступа|авторизац/i.test(item.error) ? 'Сверьте ключи, настройки JWT и время серверов, не копируя секреты в журнал.'
      : /404|не найден/i.test(item.error) ? 'Проверьте публикацию workflow и production URL.'
        : /время|тайм-аут/i.test(item.error) ? 'Сопоставьте время обработки в n8n и тайм-аут модели.'
          : /n8n/i.test(item.error) ? 'Проверьте доступность n8n и журнал выполнения соответствующего workflow.'
            : 'Проверьте журнал, состояние процесса и доступность хранилища.';
    return { ...item, recommendation };
  });
  return { needsApproval: false, output: {
    summary: stats.failed ? 'Неудачных запусков: ' + stats.failed + '. Показано последних: ' + incidents.length + '.' : 'В журнале нет сбоев.',
    ai: { mode: 'rules' }, stats, incidents,
  } };
}

export async function processTask(run, config, db, route = routeFor(run.workflowId, run.input)) {
  const { input, workflowId } = run;
  const flagged = suspicious([input.title, input.text].filter(Boolean).join('\n'));
  const executors = { support, sales, documents, research, email, monitor: () => monitor(db) };
  const result = await executors[workflowId](input, config, flagged, db, route);
  const steps = automations.find(a => a.id === workflowId).steps.map(name => ({ name, status: 'succeeded' }));
  if (result.needsApproval) steps.push({ name: 'Проверка оператором', status: 'pending_approval' });
  return { ...result, steps };
}
