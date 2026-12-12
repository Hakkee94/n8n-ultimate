import { useState } from "react";
import {
  ArrowRight, ArrowUpRight, BadgeCheck, BookOpen, Bot, ChevronRight, CircleCheck, CircleX, Clock3,
  Database, GitBranch, Inbox, MailCheck, MessageCircle, Play, ShieldCheck, Timer, Workflow, type LucideIcon,
} from "lucide-react";
import { duration, scenario, type Automation, type OpenRun, type Snapshot, type Start, type Stats } from "./model";
import { Empty, ScenarioIcon, StatusTag } from "./Widgets";
import { RunList } from "./Runs";

export function AutomationGrid({ items, start, detailed = false }: { items: Automation[]; start: Start; detailed?: boolean }) {
  return (
    <div className="automation-grid">
      {items.map(item => (
        <article className="card flow-card" key={item.id}>
          <div className="between">
            <ScenarioIcon id={item.id}/>
            {detailed ? <a className="text-btn" href={"#architecture/" + item.id}>Схема<ArrowUpRight size={14}/></a> :
              <span className="mini-play"><Play size={14} fill="currentColor"/></span>}
          </div>
          <h3>{detailed ? item.name : scenario[item.id].label}</h3>
          <p>{detailed ? item.description : scenario[item.id].hint}</p>
          {detailed ? <>
            <ol className="steps">{item.steps.map(step => <li key={step}>{step}</li>)}</ol>
            <div className="between">
              <a className="text-btn" href={"#learning/" + item.id}><BookOpen size={15}/>Разбор</a>
              <button type="button" className="btn small" onClick={() => start(item.id)}><Play size={13}/>Запустить</button>
            </div>
          </> : <button className="cover" type="button" aria-label={"Запустить: " + scenario[item.id].label} onClick={() => start(item.id)}/>}
        </article>
      ))}
    </div>
  );
}

function Node({ x, y, Icon, text, main }: { x: number; y: number; Icon: LucideIcon; text: string; main?: boolean }) {
  const size = main ? 72 : 54;
  const icon = main ? 34 : 24;
  return <g transform={"translate(" + x + " " + y + ")"} className={main ? "flow-node main-node" : "flow-node"}>
    <rect x={-size / 2} y={-size / 2} width={size} height={size} rx={main ? 20 : 15}/>
    <Icon x={-icon / 2} y={-icon / 2} size={icon} strokeWidth={1.75}/>
    <text y={size / 2 + 20} textAnchor="middle">{text}</text>
  </g>;
}

function FlowPicture() {
  return (
    <svg viewBox="0 0 442 236" className="flow-picture" role="img" aria-label="Обращение клиента, поиск по базе, черновик ответа и передача человеку">
      <defs>
        <linearGradient id="ai" x1="0%" y1="0%" x2="95%" y2="100%">
          <stop stopColor="#9385ff"/><stop offset="1" stopColor="#5543ef"/>
        </linearGradient>
        <path id="circuit" d="M56 110 H209 M209 110 H272 Q296 110 296 86 V76 Q296 53 319 53 H380 M210 110 H272 Q296 110 296 134 V144 Q296 167 319 167 H380"/>
      </defs>
      <circle cx="209" cy="110" r="80" className="orbit"/>
      <circle cx="209" cy="110" r="62" className="orbit"/>
      <use href="#circuit" className="cable"/>
      <use href="#circuit" className="flow-pulse"/>
      <Node x={56} y={110} Icon={MessageCircle} text="Вопрос"/>
      <Node x={209} y={110} Icon={Bot} text="Поддержка" main/>
      <Node x={380} y={53} Icon={Database} text="База знаний"/>
      <Node x={380} y={167} Icon={MailCheck} text="Черновик"/>
      <g className="tick" transform="translate(402,145)"><circle r="11"/><path d="M-4 0l3 3 5-6"/></g>
    </svg>
  );
}

function FirstRun({ start, data }: { start: Start; data: Snapshot }) {
  return (
    <section className="hero">
      <div className="hero-copy">
        <span className="eyebrow"><Workflow size={16}/>ПЕРВЫЙ ЗАПУСК</span>
        <h2>Как работает поддержка?</h2>
        <p>Узнайте, сколько дней есть на возврат товара. Сверьте ответ с источником из базы знаний.</p>
        <div className="line hero-actions">
          <button type="button" className="btn primary" onClick={() => start("support")}><Play size={15} fill="currentColor"/>Открыть пример</button>
          <a className="text-btn" href="#architecture/support">Схема процесса<ArrowRight size={15}/></a>
        </div>
        <small><ShieldCheck size={14}/>{data.health.aiMode === "demo" ? "Без вызова модели" : "Синтетический пример"} · Без отправки клиенту</small>
      </div>
      <div className="hero-graphic"><FlowPicture/></div>
    </section>
  );
}

function Metrics({ stats }: { stats: Stats }) {
  const finished = stats.total - stats.running;
  const entries = [
    { label: "Всего запусков", Icon: GitBranch, value: stats.total, tint: "violet", link: "#executions" },
    { label: "Без ошибок", Icon: CircleCheck, value: finished ? stats.successRate.toLocaleString("ru-RU") + " %" : "—", tint: "green", link: "#analytics" },
    { label: "На проверке", Icon: Clock3, value: stats.pending, tint: "amber", link: "#executions/pending_approval" },
    { label: "Ср. время", Icon: Timer, value: finished ? duration(stats.avgDurationMs) : "—", tint: "blue", link: "#analytics" },
  ];
  return <div className="metrics">{entries.map(({ label, Icon, value, tint, link }) => (
    <a key={label} href={link} className="card metric">
      <span className={"metric-icon " + tint}><Icon size={18}/></span>
      <span>{label}</span><strong>{value}</strong>
    </a>
  ))}</div>;
}

function ActivityChart({ stats }: { stats: Stats }) {
  const [period, setPeriod] = useState(7);
  const [point, setPoint] = useState("");
  const today = new Date();
  const days = Array.from({ length: period }, (_, i) => {
    const day = new Date(today);
    day.setUTCDate(today.getUTCDate() - period + i + 1);
    const date = day.toISOString().slice(0, 10);
    const entry = stats.daily.find(item => item.date === date);
    return { day, date, total: entry?.total || 0, failed: entry?.failed || 0 };
  });
  const peak = Math.max(4, Math.ceil(Math.max(...days.map(item => item.total)) / 4) * 4);
  const totals = days.reduce((sum, item) => ({ total: sum.total + item.total, failed: sum.failed + item.failed }), { total: 0, failed: 0 });
  const current = days.find(day => day.date === point);
  const selected = current ?? totals;
  return (
    <section className="card chart padded">
      <div className="between">
        <h2>Активность</h2>
        <select className="period" aria-label="Период графика" value={period} onChange={e => setPeriod(Number(e.target.value))}>
          <option value="7">7 дней</option><option value="14">14 дней</option><option value="30">30 дней</option>
        </select>
      </div>
      <div className="legend" aria-live="polite">
        <span><i/>Без ошибок <b>{selected.total - selected.failed}</b></span>
        <span><i/>Ошибки <b>{selected.failed}</b></span>
        <small>{current ? current.day.toLocaleDateString("ru-RU", { day: "numeric", month: "short", timeZone: "UTC" }) : "UTC"}</small>
      </div>
      <div className="bar-plot" onMouseLeave={() => setPoint("")}>
        <div className="grid-lines" aria-hidden="true">{[4, 3, 2, 1, 0].map(n => <span key={n}>{peak * n / 4}</span>)}</div>
        <div className="bars">
          {days.map(({ day, date, total, failed }, i) => (
            <button type="button" key={date} className={point === date ? "selected" : ""}
              aria-label={date + " UTC: " + total + " запусков, " + failed + " ошибок"}
              onFocus={() => setPoint(date)} onBlur={() => setPoint("")} onMouseEnter={() => setPoint(date)} onClick={() => setPoint(date)}>
              <span className="bar" style={{ height: Math.max(total ? 2 : 0, 100 * total / peak) + "%" }}>
                {failed > 0 && <span style={{ height: 100 * failed / total + "%" }}/>}
              </span>
              {(period === 7 || i % (period === 14 ? 3 : 6) === 0 || i === period - 1) &&
                <small>{day.toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit", timeZone: "UTC" })}</small>}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

function ReviewQueue({ data, onOpen }: { data: Snapshot; onOpen: OpenRun }) {
  const queue = data.runs.filter(run => run.status === "pending_approval").slice(0, 3);
  return (
    <section className="card padded review-queue">
      <div className="between"><h2>Требуют решения</h2><span className="count">{data.stats.pending}</span></div>
      {queue.length > 0 ? <div>{queue.map(run => (
        <button type="button" className="queue-item" key={run.id} onClick={() => onOpen(run)}>
          <ScenarioIcon id={run.workflowId} small/>
          <span><strong>{run.input.title || scenario[run.workflowId].label}</strong><small>{run.input.text}</small></span>
          <ChevronRight size={16}/>
        </button>
      ))}</div> :
        <div className="clear-queue">
          <span><Inbox size={25}/></span>
          <h3>{data.stats.pending ? "Нет среди последних запусков" : "Очередь пуста"}</h3>
          <p>{data.stats.pending ? "Здесь показана последняя сотня запусков." : "Здесь появятся черновики для проверки."}</p>
        </div>}
      <a className="text-btn" href="#executions/pending_approval">Открыть очередь<ArrowRight size={14}/></a>
    </section>
  );
}

export function Overview({ data, start, onOpen }: { data: Snapshot; start: Start; onOpen: OpenRun }) {
  return (
    <div className="stack">
      {data.stats.total ? <>
        <Metrics stats={data.stats}/>
        <div className="dashboard-pair"><ActivityChart stats={data.stats}/><ReviewQueue data={data} onOpen={onOpen}/></div>
        <section className="card">
          <header className="card-title between"><h2>Последние запуски</h2><a className="text-btn" href="#executions">Вся история<ArrowRight size={14}/></a></header>
          <RunList entries={data.runs.slice(0, 5)} onOpen={onOpen} compact/>
        </section>
      </> : <FirstRun data={data} start={start}/>}
      <section>
        <div className="between section-heading"><h2>Быстрый запуск</h2><a className="text-btn" href="#automations">Все процессы<ArrowRight size={14}/></a></div>
        <AutomationGrid items={data.automations} start={start}/>
      </section>
    </div>
  );
}

export function Analytics({ stats, start }: { stats: Stats; start: Start }) {
  return (
    <div className="stack">
      <Metrics stats={stats}/>
      {!stats.total ? <section className="card"><Empty title="Метрики появятся после первого запуска">
        <button className="btn" type="button" onClick={() => start("support")}><Play size={14}/>Открыть пример</button>
      </Empty></section> :
        <div className="dashboard-pair"><ActivityChart stats={stats}/>
          <section className="card padded">
            <h2>По статусам</h2>
            <div className="status-list">
              <div><StatusTag status="succeeded"/><strong>{stats.succeeded}</strong></div>
              <div><StatusTag status="approved"/><strong>{stats.approved}</strong></div>
              <div><StatusTag status="pending_approval"/><strong>{stats.pending}</strong></div>
              <div><StatusTag status="rejected"/><strong>{stats.rejected}</strong></div>
              <div><StatusTag status="running"/><strong>{stats.running}</strong></div>
              <div><StatusTag status="failed"/><strong>{stats.failed}</strong></div>
            </div>
          </section>
        </div>}
      {stats.total > 0 && <section className="card padded">
        <h2>Распределение запусков</h2>
        <div className="distribution">
          {stats.byWorkflow.map(({workflowId, total, failed}) => (
            <div key={workflowId}><span>{scenario[workflowId].label}</span>
              <span className="track"><i style={{width: 100 * total / stats.total + "%"}}/></span>
              <b>{total}</b><small>{failed} с ошибкой</small>
            </div>
          ))}
        </div>
      </section>}
      <div className="info-copy"><BadgeCheck size={16}/><p>«Без ошибок» показывает долю технически завершённых запусков без сбоя. Отклонённый или ожидающий проверки черновик не считается ошибкой процесса. На графике отражены все старты, включая ещё выполняющиеся.</p></div>
      {stats.failed > 0 && <a className="text-btn" href="#executions/failed"><CircleX size={15}/>Открыть ошибки процессов<ArrowRight size={14}/></a>}
    </div>
  );
}
