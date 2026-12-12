import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowRight, Check, ChevronRight, CircleCheck, CircleX, Clock3, Copy, ExternalLink, FileText, ListTree,
  LoaderCircle, RotateCw, Search, X,
} from "lucide-react";
import {
  aiLabel, api, duration, engineLabel, formatDate, problem, scenario, statuses,
  type OpenRun, type Output, type Run, type Snapshot, type Status, type WorkflowId,
} from "./model";
import { Dialog, Empty, Notice, ScenarioIcon, StatusTag } from "./Widgets";

export function RunList({ entries, onOpen, compact }: { entries: Run[]; onOpen: OpenRun; compact?: boolean }) {
  if (!entries.length) return <Empty title="Здесь пока нет запусков">Запустите один из процессов или измените фильтры.</Empty>;
  return <div className={"runs-list" + (compact ? " compact" : "")}>
    {!compact && <div className="run-line table-label"><span>Процесс и запрос</span><span>Статус</span><span>Запуск</span><span>Время</span></div>}
    {entries.map(run => (
      <button key={run.id} className="run-line" type="button" onClick={() => onOpen(run)}>
        <span className="line"><ScenarioIcon id={run.workflowId} small/><span className="run-name">
          <strong>{scenario[run.workflowId].label}</strong>
          <small>{run.input.title || run.input.fileName || run.input.text}</small>
        </span></span>
        <StatusTag status={run.status}/>
        <time dateTime={run.createdAt}>{formatDate(run.createdAt)}</time>
        {!compact && <span className="elapsed">{duration(run.durationMs)}</span>}
        <ChevronRight className="row-arrow" size={16}/>
      </button>
    ))}
  </div>;
}

export function History({ data, onOpen, initial }: { data: Snapshot; onOpen: OpenRun; initial?: string }) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState(initial && Object.hasOwn(statuses, initial) ? initial : "");
  const [workflow, setWorkflow] = useState("");
  const [offset, setOffset] = useState(0);
  const [remote, setRemote] = useState<{ path: string; entries: Run[]; error?: string }>();
  const total = status ? data.stats[status === "pending_approval" ? "pending" : status as Exclude<Status, "pending_approval">] : data.stats.total;
  const path = (offset || (status && data.stats.total > data.runs.length)) ?
    "runs?limit=100&offset=" + offset + (status ? "&status=" + status : "") : "";
  useEffect(() => {
    if (!path) return;
    let active = true;
    api<{ runs: Run[] }>(path)
      .then(result => { if (active) setRemote({ path, entries: result.runs }); })
      .catch(e => { if (active) setRemote({ path, entries: [], error: problem(e) }); });
    return () => { active = false; };
  }, [path, data]);
  const entries = !path ? data.runs : remote?.path === path ? remote.entries : [];
  const matches = entries.filter(run =>
    (!status || run.status === status) && (!workflow || run.workflowId === workflow) &&
    [run.id, run.input.title, run.input.fileName, run.input.text, run.output?.summary, run.error]
      .some(text => text?.toLowerCase().includes(query.trim().toLowerCase())));
  return (
    <section className="card">
      <div className="toolbar">
        <label className="search"><Search size={16}/><input aria-label="Поиск по истории" type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Запрос, результат или ID"/></label>
        <select aria-label="Процесс" value={workflow} onChange={e => setWorkflow(e.target.value)}>
          <option value="">Все процессы</option>
          {data.automations.map(item => <option value={item.id} key={item.id}>{scenario[item.id].label}</option>)}
        </select>
        <select aria-label="Статус" value={status} onChange={e => { setOffset(0); setStatus(e.target.value); }}>
          <option value="">Все статусы</option>
          {Object.entries(statuses).map(([id, value]) => <option value={id} key={id}>{value.label}</option>)}
        </select>
      </div>
      {path && remote?.path !== path ? <Empty title="Загрузка истории…"/> :
        path && remote?.error ? <Notice>{remote.error}</Notice> : <RunList entries={matches} onOpen={onOpen}/>}
      <footer className="table-foot">
        <span>На странице: {matches.length} · Всего по статусу: {total}</span>
        {(offset > 0 || total > 100) && <div className="line">
          <button type="button" className="text-btn" disabled={!offset} onClick={() => setOffset(offset - 100)}>Назад</button>
          <span>{offset / 100 + 1} / {Math.max(1, Math.ceil(total / 100))}</span>
          <button type="button" className="text-btn" disabled={offset + 100 >= total} onClick={() => setOffset(offset + 100)}>Далее</button>
        </div>}
      </footer>
    </section>
  );
}

const labels: Record<string, string> = {
  lead: "Данные лида", score: "Оценка", budget: "Бюджет", name: "Имя", company: "Компания", email: "Почта",
  intent: "Намерение", topic: "Тема", priority: "Приоритет", notification: "Уведомление", escalated: "Передано оператору",
  documentType: "Тип документа", fields: "Реквизиты", issues: "Замечания", valid: "Проверка пройдена",
  category: "Категория", tasks: "Задачи", facts: "Факты", assumptions: "Предположения", stats: "Статистика",
  incidents: "Сбои", total: "Всего", failed: "С ошибками", successRate: "Успешность, %", avgDurationMs: "Среднее, мс",
  sourceId: "Источник", text: "Текст", error: "Ошибка", recommendation: "Рекомендация", canRetry: "Повтор доступен",
  id: "ID", workflowId: "Процесс", createdAt: "Создано", number: "Номер", date: "Дата", amount: "Сумма",
  currency: "Валюта", supplier: "Поставщик", title: "Тема", fileName: "Файл", mimeType: "Формат", reason: "Причина",
};

function Field({ value }: { value: unknown }): ReactNode {
  if (value == null || value === "") return <span className="muted">Нет данных</span>;
  if (typeof value === "boolean") return value ? "Да" : "Нет";
  if (Array.isArray(value)) return value.length ? <ul className="result-list">{value.map((v, i) => <li key={i}><Field value={v}/></li>)}</ul> : <span className="muted">Нет</span>;
  if (typeof value === "object") return <dl className="field-list">{Object.entries(value).map(([key, val]) =>
    <div key={key} className={typeof val === "object" && val !== null ? "nested" : ""}><dt>{labels[key] || key}</dt><dd><Field value={val}/></dd></div>)}</dl>;
  return String(value);
}

function Draft({ text }: { text: string }) {
  const [hint, setHint] = useState("");
  return (
    <section>
      <div className="between"><h3>Черновик ответа</h3><button className="text-btn" type="button" onClick={async () => {
        try { await navigator.clipboard.writeText(text); setHint("Скопировано"); } catch { setHint("Скопируйте вручную"); }
      }}><Copy size={14}/>{hint || "Копировать"}</button></div>
      <p className="draft">{text}</p>
    </section>
  );
}
function Result({ output, workflowId, load }: { output: Output; workflowId: WorkflowId; load: (id: string) => void }) {
  const { summary, draft, sources, ai, ...fields } = output;
  return (
    <>
      {summary && <p className="summary">{summary}</p>}
      {ai?.fallback && <Notice>Резервный режим: {typeof ai.fallback === "string" ? ai.fallback : "ответ модели не использован"}</Notice>}
      {draft && <Draft text={draft}/>}
      {sources && sources.length > 0 && <section>
        <h3>Источники · {sources.length}</h3>
        {sources.map((source, i) => (
          <details className="source" key={source.id || i} open={sources.length === 1}>
            <summary><FileText size={16}/><span>[{i + 1}] {source.title || source.id}</span></summary>
            <p>{source.excerpt}</p>
            {source.url && /^https:\/\//i.test(source.url) &&
              <a className="text-btn" href={source.url} target="_blank" rel="noopener noreferrer">Открыть источник <ExternalLink size={14}/></a>}
          </details>
        ))}
      </section>}
      {Object.keys(fields).length > 0 && <section><h3>Результат</h3><Field value={fields}/></section>}
      {workflowId === "monitor" && Array.isArray(fields.incidents) && fields.incidents.length > 0 && (
        <div className="stack-sm">
          {fields.incidents.map(item => (
            <button type="button" className="btn" key={item.id} onClick={() => load(item.id)}>
              Разобрать сбой · {String(item.id).slice(0, 8)}<ArrowRight size={15}/>
            </button>
          ))}
        </div>
      )}
    </>
  );
}

export function RunDetails({ run, close, onDone }: { run: Run; close: () => void; onDone: OpenRun }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  async function request(path: string, body?: unknown) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await api<{ run: Run }>("runs/" + path, body);
      if (active.current) onDone(result.run);
    } catch (e) { setError(problem(e)); }
    finally { setBusy(false); }
  }
  // Keep the original inference in the audit JSON, not a stale request for review in the summary.
  const resolved = run.status === "approved" || run.status === "rejected";
  const decision = (choice: "approve" | "reject") => request(run.id + "/decision", { decision: choice });
  return (
    <Dialog title="Детали запуска" close={close} drawer>
      <div className="drawer-body">
        <div className="between">
          <div className="line"><ScenarioIcon id={run.workflowId}/><div><h2>{scenario[run.workflowId].label}</h2><small>{formatDate(run.createdAt)}</small></div></div>
          <StatusTag status={run.status}/>
        </div>
        <div className="run-meta">
          <span>{engineLabel(run.engine)}</span>
          {run.output?.ai?.mode && <span>{aiLabel(run.output.ai.mode)}</span>}
          <span><Clock3 size={13}/>{duration(run.durationMs)}</span>
          <code title={run.id}>#{run.id.slice(0, 8)}</code>
        </div>
        {run.parentId && <button className="text-btn" onClick={() => request(run.parentId!)} type="button">Исходный запуск #{run.parentId.slice(0, 8)}<ArrowRight size={14}/></button>}
        {run.status === "running" && <div className="line" role="status"><LoaderCircle className="spin" size={17}/> Выполняется. Можно закрыть это окно.</div>}
        {run.error && <Notice>{run.error}</Notice>}
        {run.status === "approved" && <p className="positive">Решение сохранено локально. Ничего не отправлено во внешние сервисы.</p>}
        {run.status === "rejected" && <p>Решение сохранено. Действие отклонено.</p>}
        {run.output && <Result workflowId={run.workflowId} output={resolved ? { ...run.output, summary: undefined } : run.output} load={id => request(id)}/>}
        <details className="fold"><summary>Входные данные</summary><Field value={run.input}/></details>
        {Boolean(run.steps?.length) && <section>
          <h3>Этапы выполнения</h3>
          <ol className="progress">
            {run.steps?.map((step, index) => (
              <li key={index}>
                {step.status === "failed" || step.status === "rejected" ? <CircleX size={17} className="danger"/> :
                  step.status === "pending_approval" || step.status === "running" ? <Clock3 size={17}/> : <CircleCheck size={17} className="success"/>}
                {step.name}
              </li>
            ))}
          </ol>
        </section>}
        <details className="fold"><summary>Полный JSON</summary><pre>{JSON.stringify(run, null, 2)}</pre></details>
        <a href={"#architecture/" + run.workflowId} onClick={close} className="text-btn"><ListTree size={16}/>Разобрать схему n8n<ArrowRight size={14}/></a>
        {run.status === "failed" && !run.canRetry && <p>Повтор недоступен: проверьте историю последующих попыток.</p>}
      </div>
      {(run.status === "pending_approval" || run.canRetry || error) && (
        <footer className="decision">
          {error && <Notice>{error}</Notice>}
          {run.status === "pending_approval" && <>
            <p>Только локальное решение. Внешняя отправка отключена.</p>
            <div className="line">
              <button className="btn" type="button" disabled={busy} onClick={() => decision("reject")}><X size={16}/>Отклонить</button>
              <button className="btn primary" type="button" disabled={busy} onClick={() => decision("approve")}><Check size={16}/>Одобрить</button>
            </div>
          </>}
          {run.canRetry && <button className="btn primary" type="button" disabled={busy} onClick={() => request(run.id + "/retry", {})}>
            <RotateCw size={16} className={busy ? "spin" : ""}/>Повторить запуск
          </button>}
        </footer>
      )}
    </Dialog>
  );
}
