import { useState } from "react";
import { ArrowRight, Bot, ChevronRight, Database, FileText, Globe2, LoaderCircle, Mail, Moon, Search, ShieldCheck, Sun, Workflow } from "lucide-react";
import { aiLabel, api, engineLabel, formatDate, problem, type Entry, type Health, type OpenRun, type Run, type Start } from "./model";
import { Empty, Notice } from "./Widgets";

export function Knowledge({ documents, start }: { documents: Entry[]; start: Start }) {
  const [query, setQuery] = useState("");
  const list = documents.filter(doc => (doc.title + " " + doc.text).toLowerCase().includes(query.trim().toLowerCase()));
  return <div className="stack">
    <div className="between">
      <label className="search"><Search size={16}/><input aria-label="Поиск по статьям" type="search" placeholder="Поиск по статьям" value={query} onChange={e => setQuery(e.target.value)}/></label>
      <button type="button" className="text-btn" onClick={() => start("support")}>Задать вопрос<ArrowRight size={14}/></button>
    </div>
    <div className="info-copy"><Database size={17}/><p>Короткие статьи для поддержки. Процесс находит их по ключевым словам. Файлы из «Обработки документов» сохраняются отдельно и в поиск не попадают.</p></div>
    {list.length ? <div className="pair">{list.map(doc => <article className="card padded article" key={doc.id}>
      <h3><FileText size={17}/>{doc.title}</h3>
      <p>{doc.text}</p><small>Источник · {doc.id}</small>
    </article>)}</div> : <Empty title="Статей не найдено">Попробуйте сократить запрос.</Empty>}
  </div>;
}

const lists = {
  crm: { title: "CRM", key: "leads" },
  documents: { title: "Документы", key: "documents" },
  outbox: { title: "Локальная очередь", key: "messages" },
};
type Archive = keyof typeof lists;
type RecordRow = { runId: string; createdAt: string; email?: string; name?: string; company?: string; score?: number; fileName?: string; valid?: boolean; body?: string; recipient?: string; };
function Records({ open }: { open: OpenRun }) {
  const [rows, setRows] = useState<RecordRow[]>([]);
  const [tab, setTab] = useState<Archive>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function load(id: Archive) {
    setError(""); setTab(id); setBusy(true); setRows([]);
    try {
      const result = await api<Record<string, RecordRow[]>>(id);
      setRows(result[lists[id].key]);
    } catch (e) { setError(problem(e)); }
    finally { setBusy(false); }
  }
  async function inspect(id: string) {
    setBusy(true); setError("");
    try { open((await api<{run: Run}>("runs/" + id)).run); }
    catch (e) { setError(problem(e)); }
    finally { setBusy(false); }
  }
  return <section className="card padded">
    <h2>Записи в Hub</h2>
    <p className="small-copy">До 100 последних записей. Выберите раздел, затем откройте исходный запуск.</p>
    <div className="tabs">{(Object.keys(lists) as Archive[]).map(id => (
      <button type="button" key={id} disabled={busy} onClick={() => load(id)} aria-pressed={tab === id}>{lists[id].title}</button>
    ))}{busy && <LoaderCircle className="spin" size={18}/>}</div>
    {error && <Notice>{error}</Notice>}
    {tab && !busy && !error && !rows.length && <Empty title="Записей пока нет"/>}
    {rows.map(row => (
      <button key={row.runId} type="button" className="queue-item" onClick={() => inspect(row.runId)} disabled={busy}>
        <span><strong>{tab === "crm" ? row.name || row.company || row.email || "Лид" : tab === "documents" ? row.fileName : row.recipient}</strong>
          <small>{tab === "crm" ? "Оценка: " + row.score + (row.email ? " · " + row.email : "") : tab === "documents" ? row.valid ? "Проверен" : "Требует внимания" : row.body}</small></span>
        <time>{formatDate(row.createdAt)}</time><ChevronRight size={16}/>
      </button>
    ))}
  </section>;
}

export function Integrations({ health, open }: { health: Health; open: OpenRun }) {
  const services = [
    { name: "Движок процессов", Icon: Workflow, value: engineLabel(health.engine),
      body: health.engine === "demo" ? "Hub обрабатывает запросы сам, без вызова n8n." : "Выбраны рабочие вебхуки n8n. Реальную доступность показывает результат запуска." },
    { name: "Модель", Icon: Bot, value: aiLabel(health.aiMode),
      body: health.aiMode === "demo" ? "Ответы по правилам и шаблонам. Нет расходов на модель." : health.aiReady ? "Конфигурация задана. Невалидный ответ модели не применяется." : "Конфигурация неполна. Используются правила." },
    { name: "Данные Hub", Icon: Database, value: health.storage === "sqlite" ? "SQLite" : health.storage,
      body: "История операций, решения, текстовые документы и демонстрационная CRM." },
    { name: "Источники", Icon: Globe2, value: health.researchLive ? "Справки + npm" : "Локальные справки",
      body: health.researchLive ? "Помимо справок можно запросить из npm версию разрешённого пакета." : "Подготовленные выдержки со ссылками. Без живого поиска в интернете." },
    { name: "Почта и уведомления", Icon: Mail, value: "Локально",
      body: "Одобрение сохраняет черновик в очереди. Почтовый провайдер не подключён." },
  ];
  return <div className="stack">
    <section className="card services">
      {services.map(({ name, Icon, value, body }) => (
        <div key={name}><span className="metric-icon violet"><Icon size={18}/></span><div><h3>{name}</h3><p>{body}</p></div><b>{value}</b></div>
      ))}
    </section>
    <Records open={open}/>
  </div>;
}

export function Settings({ dark, toggleTheme, refresh, setRefresh, health }: {
  dark: boolean; toggleTheme: () => void; refresh: boolean; setRefresh: (value: boolean) => void; health?: Health;
}) {
  return <div className="stack">
    <section className="card padded settings">
      <h2>В этом браузере</h2>
      <div className="between"><div><h3>Оформление</h3><p>Тема применяется ко всем разделам.</p></div>
        <div className="tabs">
          <button type="button" aria-pressed={!dark} onClick={() => dark && toggleTheme()}><Sun size={15}/>Светлая</button>
          <button type="button" aria-pressed={dark} onClick={() => !dark && toggleTheme()}><Moon size={15}/>Тёмная</button>
        </div>
      </div>
      <div className="between"><div><h3>Автообновление</h3><p>Обновлять данные каждые 30 секунд, пока вкладка открыта и видна.</p></div>
        <button type="button" role="switch" aria-label="Автообновление" aria-checked={refresh} className="switch" onClick={() => setRefresh(!refresh)}><span/></button>
      </div>
    </section>
    <section className="card padded stack-sm">
      <h2>Конфигурация сервера</h2>
      <p>Меняется при запуске Hub. Секреты в браузер не передаются.</p>
      {health && <pre>HUB_ENGINE={health.engine}{"\n"}AI_MODE={health.aiMode}{"\n"}RESEARCH_LIVE={String(health.researchLive)}</pre>}
      <p>Чтобы подключить Ollama, укажите <code>AI_MODE=ollama</code>, имя локальной модели и адрес в настройках сервера. Для облака нужны отдельный ключ и явное разрешение платных запросов.</p>
      <a className="text-btn" href="#integrations">Режимы интеграций<ArrowRight size={14}/></a>
    </section>
    <div className="info-copy"><ShieldCheck size={18}/><p>Локальный стенд без учётных записей. Не публикуйте его в интернете и не вводите данные реальных клиентов.</p></div>
  </div>;
}
