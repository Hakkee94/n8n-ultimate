import { infer, string, enumeration } from './model.mjs';
import { isObject } from './contract.mjs';

const currencySymbol = /₽|руб\.?|RUB|USD|EUR|€|\$/i;
const mail = /(?<![a-z0-9._%+-])[a-z0-9._%+-]{1,64}@[a-z0-9.-]{1,180}\.[a-z]{2,24}/i;
const normal = text => text.replace(/\s+/gu, ' ').toLowerCase();
const supported = (source, part) => !part || (part.length < 200 && part.trim() === part && normal(source).includes(normal(part)));
const excerpt = text => text.slice(0, 5_000);

// Only explicit labels and currency-bearing amounts are admitted. A date/ID is not a budget.
function price(value) {
  const match = /^(?:[€$₽]\s*)?([+-]?[\d\s]+(?:[.,]\d{1,2})?)\s*(тыс\.?|млн\.?|k)?\s*(?:₽|руб(?:\.|лей|ля|ль)?|RUB|USD|EUR|€|\$)?$/i.exec(value.trim());
  if (!match) return null;
  const amount = match[1].replace(/\s+/g, ' ').trim();
  if (!/^[+-]?(?:\d+|\d{1,3}(?: \d{3})+)(?:[.,]\d{1,2})?$/.test(amount)) return null;
  const scale = match[2] ? (/млн/i.test(match[2]) ? 1_000_000 : 1000) : 1;
  const number = Math.round(Number(amount.replaceAll(' ', '').replace(',', '.')) * scale * 100) / 100;
  return number > 0 && number <= 1e12 ? number : null;
}

function currency(value) {
  if (/₽|руб|RUB/i.test(value)) return 'RUB';
  if (/\$|USD/i.test(value)) return 'USD';
  if (/€|EUR/i.test(value)) return 'EUR';
  return null;
}

function budgetFrom(text) {
  const clean = normal(text);
  const marker = /(?:бюджет|budget)[ :]{0,8}/i.exec(clean);
  const segment = marker ? clean.slice(marker.index + marker[0].length, marker.index + marker[0].length + 100) : clean;
  const money = /(?<![\d+.,-])(?:[€$₽] ?)?[+-]?\d[\d ]{0,22}(?:[.,]\d{1,2})? ?(?:тыс\.?|млн\.?|k)? ?(?:₽|руб(?:\.|лей|ля|ль)?|RUB|USD|EUR|€|\$)/i;
  const parsed = money.exec(segment)?.[0];
  if (parsed) return parsed;
  if (!marker) return '';
  return /^(?:[€$₽] ?)?[+-]?\d[\d ]{0,22}(?:[.,]\d{1,2})? ?(?:тыс\.?|млн\.?|k)?/i.exec(segment)?.[0]?.trim() || '';
}

export async function sales(input, config, flagged) {
  const { text } = input;
  const name = /(?:имя[:\s]+|меня зовут\s+|name[:\s]+)([^\n,.;!@]{2,80})/i.exec(text)?.[1]?.trim();
  const company = /(?:компания[:\s]+|из компании\s+|company[:\s]+)([^\n,.;!@]{2,100})/i.exec(text)?.[1]?.trim();
  const budgetQuote = budgetFrom(text);
  const detectedEmail = text.match(mail)?.[0];
  const { ai, value } = await infer(config, {
    flagged, data: { text: excerpt(text) },
    instruction: 'Скопируй имя, организацию, email и бюджет (с валютой) как точные фрагменты заявки. Для отсутствующего поля верни пустую строку.',
    properties: { name: string, company: string, email: string, budget: string },
    accept: v => Object.values(v).every(s => supported(text, s))
      && (!v.email || mail.exec(v.email)?.[0] === v.email)
      && (!v.budget || (price(v.budget) !== null && (currencySymbol.test(v.budget) || v.budget === budgetQuote))),
  });
  const quote = budgetQuote || value?.budget || '';
  const budget = price(quote);
  const email = input.email || detectedEmail || value?.email || null;
  const organization = company || value?.company || null;
  const person = name || value?.name || null;
  // Explainable score. The model never chooses the grade or writes a CRM row.
  const signals = {
    contact: email ? 35 : 0,
    company: organization ? 20 : 0,
    budget: budget ? 25 : 0,
    timeline: /срок|до пятниц|в этом месяце|недел|завтра|\d{1,2}\.\d{1,2}\.\d{2,4}|deadline|week|month/i.test(text) ? 20 : 0,
  };
  const score = Object.values(signals).reduce((a, b) => a + b, 0);
  const lead = { name: person, email, company: organization, budget, currency: currency(quote), score, signals };
  const greeting = person && !flagged ? 'Здравствуйте, ' + person + '!' : 'Здравствуйте!';
  const draft = greeting + ' Спасибо за заявку' + (organization && !flagged ? ' от ' + organization : '')
    + '. ' + (budget ? 'Предлагаю обсудить объём работ и сроки на короткой встрече.' : 'Уточните, пожалуйста, ориентировочный бюджет и сроки запуска.');
  const notification = 'Новая заявка: ' + (organization || person || 'без названия') + ' · ' + score + '/100. '
    + (email ? 'Контакт в CRM.' : 'Нужен контакт.');
  return { needsApproval: false, output: {
    summary: 'Лид: ' + score + '/100. ' + (email ? 'Контакт указан.' : 'Запросите контакт.'),
    ai, lead, draft, notification,
  } };
}

function documentText(input, issues) {
  const { text, fileName = '', mimeType = '' } = input;
  if (/\.json$/i.test(fileName) || mimeType.startsWith('application/json')) {
    try {
      const record = JSON.parse(text);
      if (isObject(record) && Object.values(record).every(v => ['string', 'number'].includes(typeof v))) {
        return Object.entries(record).map(([k, v]) => k + ': ' + v).join('\n');
      }
      issues.push('Ожидается один плоский JSON-объект со строками или числами.');
    } catch { issues.push('Некорректный JSON.'); }
  } else if (/\.csv$/i.test(fileName) || mimeType.startsWith('text/csv')) {
    const [header, row, ...rest] = text.split(/\r?\n/);
    const sep = header.includes(';') ? ';' : ',';
    const keys = header.split(sep);
    const values = row?.split(sep);
    if (!text.includes('"') && !rest.length && keys.length > 1 && values?.length === keys.length) {
      return keys.map((k, i) => k.trim() + ': ' + values[i].trim()).join('\n');
    }
    issues.push('Ожидается CSV с заголовком и одной строкой, без кавычек и вложенных разделителей.');
  }
  return text;
}

function isoDate(raw) {
  if (!raw) return null;
  const parts = raw.split(/[./-]/);
  if (parts[0]?.length === 2) parts.reverse();
  const iso = parts.join('-');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const date = new Date(iso + 'T00:00:00Z');
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === iso ? iso : null;
}

export async function documents(input, config, flagged) {
  const issues = [];
  if (flagged) issues.push('Обнаружена инструкция вместо реквизитов. Нужна ручная проверка.');
  const text = documentText(input, issues);
  const invoice = /сч[её]т|invoice|к оплате/i.test(text);
  const contract = /договор|контракт|contract|agreement/i.test(text);
  const { ai, value } = await infer(config, {
    flagged, data: { text: excerpt(text) },
    instruction: 'Определи тип документа и дословно извлеки номер, дату, итоговую сумму (вместе с валютой). Пустая строка, если нет реквизита.',
    properties: { documentType: enumeration('invoice', 'contract', 'other'), number: string, date: string, total: string },
    accept: v => [v.number, v.date, v.total].every(s => supported(text, s))
      && (!v.number || /^[\p{L}\d./_-]{1,60}$/u.test(v.number))
      && (!v.date || isoDate(v.date)) && (!v.total || (price(v.total) && currencySymbol.test(v.total))),
  });
  const documentType = invoice ? 'invoice' : contract ? 'contract' : value?.documentType || 'other';
  const number = /(?:№|number\s*[:=]|номер\s*[:=]|invoice\s*(?:#|no\.?\s*)|contract\s*#)\s*([\p{L}\d./_-]{1,60})/iu.exec(text)?.[1]
    || value?.number || null;
  const rawDate = /\b(?:\d{2}[./-]\d{2}[./-]\d{4}|\d{4}-\d{2}-\d{2})\b/.exec(text)?.[0] || value?.date;
  const date = isoDate(rawDate);
  const totals = [...text.matchAll(/(?:итого(?: к оплате)?|сумма|к оплате|total|amount)[:= \t]*([^\r\n]{1,80})/gi)].map(m => m[1].trim());
  const rawTotal = totals.at(-1) || value?.total || '';
  const amount = price(rawTotal);
  const unit = currency(rawTotal) || currency(/(?:валюта|currency)\s*[:=]\s*(\S+)/i.exec(text)?.[1] || '');
  if (documentType === 'other') issues.push('Тип не распознан: поддерживаются счёт и договор.');
  if (!number) issues.push('Не найден номер документа.');
  if (!date) issues.push(rawDate ? 'Некорректная дата.' : 'Не найдена дата.');
  if (new Set(totals).size > 1) issues.push('Несколько итоговых сумм. Сверьте документ вручную.');
  if (documentType === 'invoice' && !amount) issues.push('Нет проверенной положительной суммы.');
  if (documentType === 'invoice' && !unit) issues.push('Валюта не указана или не поддерживается.');
  const valid = issues.length === 0;
  return { needsApproval: false, output: {
    summary: valid ? 'Реквизиты проверены и сохранены.' : 'Документ сохранён. Требуется проверка: ' + issues.length + '.',
    ai, documentType, fields: { number, date, amount, currency: unit }, valid, issues,
  } };
}
