import { catalog } from './fixtures.js';
const $ = id => document.getElementById(id);
const show = (parent, tag, content) => {
  const el = document.createElement(tag);
  if (content) el.textContent = content;
  parent.append(el);
  return el;
};
let current = 0;
const selected = () => catalog[current].cases[Number($('scenario').value)];
const state = (text, kind = '') => { $('state').textContent = text; $('state').className = 'state ' + kind; };

const choices = catalog.map(({ short }, i) => {
  const button = show($('workflows'), 'button');
  button.type = 'button';
  button.className = 'choice';
  show(button, 'span', String(i + 1).padStart(2, '0')).setAttribute('aria-hidden', 'true');
  show(button, 'b', short);
  button.onclick = () => switchTo(i);
  return button;
});
function reset() {
  const entry = selected();
  $('input').textContent = [entry.input.title, entry.input.email, entry.input.fileName, entry.input.text].filter(Boolean).join('\n');
  drawTrace(false);
  $('output').replaceChildren();
  show($('output'), 'p', 'После запуска здесь появятся результат и его основание.');
  $('review').hidden = true;
  $('decision').textContent = '';
  state('Не запущен');
}
function drawTrace(done, reviewed = false) {
  $('trace').replaceChildren();
  selected().steps.forEach(({ name, status }, i) => {
    const row = show($('trace'), 'li');
    const visited = done && (status === 'succeeded' || reviewed);
    if (visited) row.className = 'done';
    show(row, 'span', visited ? '✓' : String(i + 1)).setAttribute('aria-hidden', 'true');
    show(row, 'b', name);
  });
}
function switchTo(i) {
  current = i;
  const entry = catalog[i];
  choices.forEach((choice, n) => choice.setAttribute('aria-pressed', String(n === i)));
  $('tag').textContent = 'ПРОЦЕСС ' + String(i + 1).padStart(2, '0');
  $('title').textContent = entry.name;
  $('description').textContent = entry.description;
  $('scenario').replaceChildren();
  entry.cases.forEach(({ label }, n) => { show($('scenario'), 'option', label).value = String(n); });
  reset();
}
function run() {
  const entry = selected();
  drawTrace(true);
  $('output').replaceChildren();
  $('decision').textContent = '';
  const out = $('output');
  const data = entry.output;
  show(out, 'p', data.summary);
  if (data.draft) {
    const box = show(out, 'blockquote');
    show(box, 'cite', 'Черновик');
    show(box, 'span', data.draft);
  }
  if (data.fields) show(out, 'pre', JSON.stringify(data.fields, null, 2));
  if (data.issues?.length || data.tasks?.length) {
    const list = show(out, 'ul');
    (data.issues?.length ? data.issues : data.tasks).forEach(item => show(list, 'li', item));
  }
  if (data.assumptions?.length) {
    const box = show(out, 'blockquote');
    show(box, 'cite', 'Гипотеза для проверки');
    data.assumptions.forEach(item => show(box, 'p', item));
  }
  if (data.sources?.length) {
    for (const source of data.sources) {
      const box = show(out, 'blockquote');
      const cite = show(box, 'cite');
      if (source.url?.startsWith('https://')) show(cite, 'a', source.title).href = source.url;
      else cite.textContent = source.title;
      show(box, 'span', source.excerpt);
    }
  }
  if (data.incidents?.length) {
    for (const incident of data.incidents) {
      const box = show(out, 'blockquote');
      show(box, 'cite', incident.id + ' · ' + incident.error);
      show(box, 'p', incident.recommendation);
    }
  }
  $('review').hidden = !entry.needsApproval;
  if (entry.needsApproval) state('На проверке', 'review');
  else if (data.valid === false) state('Есть замечания', 'review');
  else state('Пример завершён', 'ok');
}
function decide(approved) {
  const entry = selected();
  if (!entry.needsApproval || $('review').hidden) return;
  $('review').hidden = true;
  drawTrace(true, true);
  state(approved ? 'Одобрено в демо' : 'Отклонено в демо', approved ? 'ok' : '');
  $('decision').textContent = approved
    ? (catalog[current].id === 'email' ? 'Показано добавление в учебную очередь. Письмо не отправлено.' : 'Решение отмечено на этой странице. Клиенту ничего не отправлено.')
    : 'В этом примере черновик отклонён. Никаких внешних действий.';
  $('run').focus();
}
$('scenario').onchange = reset;
$('run').onclick = run;
$('approve').onclick = () => decide(true);
$('reject').onclick = () => decide(false);
switchTo(0);
