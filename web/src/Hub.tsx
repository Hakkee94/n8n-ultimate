"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import {
  Activity, ArrowRight, BookOpen, Bot, ChartNoAxesCombined, ChevronRight, CircleHelp, Database, GitFork,
  LayoutDashboard, Menu, Moon, Play, Plug, RefreshCw, Settings2, Sun, Workflow, X,
} from "lucide-react";
import { aiLabel, api, engineLabel, fetchSnapshot, problem, type Run, type Snapshot, type WorkflowId } from "./model";
import { Analytics, AutomationGrid, Overview } from "./Overview";
import { Agents, Guide } from "./Guides";
import { Launch } from "./Launch";
import { History, RunDetails } from "./Runs";
import { Integrations, Knowledge, Settings } from "./Workspace";
import { Brand, Notice } from "./Widgets";

const sections = {
  overview: { title: "Обзор", Icon: LayoutDashboard, description: "Процессы и результаты вашей команды" },
  automations: { title: "Автоматизации", Icon: Workflow, description: "Выберите сценарий и проверьте его на примере или своих данных" },
  agents: { title: "AI-агенты", Icon: Bot, description: "Роли, ограничения и фактический источник последнего ответа" },
  executions: { title: "История запусков", Icon: Activity, description: "Откройте запуск, чтобы проверить результат или принять решение" },
  analytics: { title: "Аналитика", Icon: ChartNoAxesCombined, description: "Сводка за всё время и активность по дням" },
  knowledge: { title: "База знаний", Icon: Database, description: "Материалы для ответов на обращения клиентов" },
  integrations: { title: "Интеграции", Icon: Plug, description: "Режимы работы и сохранённые записи" },
  architecture: { title: "Архитектура", Icon: GitFork, description: "Выберите узел и пройдите по веткам рабочего процесса" },
  learning: { title: "Центр обучения", Icon: BookOpen, description: "Как устроены процессы, что проверить и как об этом рассказать" },
  settings: { title: "Настройки", Icon: Settings2, description: "Параметры интерфейса и текущая конфигурация сервера" },
} as const;
type Page = keyof typeof sections;

function subscribe(listener: () => void) {
  window.addEventListener("hashchange", listener);
  return () => window.removeEventListener("hashchange", listener);
}
function getHash() { return window.location.hash.slice(1); }
function getInitial() { return "overview"; }

function Sidebar({ data, close }: { data?: Snapshot; close: () => void }) {
  const page = useSyncExternalStore(subscribe, getHash, getInitial).split("/")[0] || "overview";
  const nav = (id: Page) => {
    const { title, Icon } = sections[id];
    return <a key={id} href={"#" + id} className="nav-item" aria-current={page === id ? "page" : undefined} onClick={close}>
      <Icon size={18}/>{title}
      {id === "executions" && !!data?.stats.pending && <span className="nav-count" title="Ожидают проверки">{data.stats.pending}</span>}
    </a>;
  };
  return <div className="sidebar-content">
    <div className="sidebar-top" onClick={close}><Brand/><button className="icon-btn mobile" type="button" aria-label="Закрыть меню"><X size={20}/></button></div>
    <nav aria-label="Разделы">
      <small>Платформа</small>
      {nav("overview")}{nav("automations")}{nav("agents")}{nav("executions")}{nav("analytics")}
      <small>Ресурсы</small>
      {nav("knowledge")}{nav("integrations")}{nav("architecture")}{nav("learning")}
    </nav>
    <div className="sidebar-bottom">
      {nav("settings")}
      <a className="env-card" href="#integrations" onClick={close}>
        <span><i/>{data ? engineLabel(data.health.engine) : "Локальный Hub"}</span>
        <small>{data ? "AI · " + aiLabel(data.health.aiMode) : "Нет данных о режиме"}</small>
        <ChevronRight size={15}/>
      </a>
    </div>
  </div>;
}

function save(key: string, value: string) {
  try { localStorage.setItem("ultimate." + key, value); } catch { /* The preference remains in memory. */ }
}

export default function Hub() {
  const [route, slug] = useSyncExternalStore(subscribe, getHash, getInitial).split("/");
  const page = Object.hasOwn(sections, route) ? route as Page : "overview";
  const section = sections[page];
  const [dark, setDark] = useState(false);
  const [auto, setAuto] = useState(true);
  const [data, setData] = useState<Snapshot>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [form, setForm] = useState<{ id?: WorkflowId }>();
  const [run, setRun] = useState<Run>();
  const sequence = useRef(0);
  const mobile = useRef<HTMLDialogElement>(null);

  const refresh = useCallback(async () => {
    const id = ++sequence.current;
    setLoading(true);
    try {
      const current = await fetchSnapshot();
      if (sequence.current !== id) return;
      setData(current);
      setError("");
      setRun(prev => prev ? current.runs.find(row => row.id === prev.id && row.updatedAt >= prev.updatedAt) ?? prev : undefined);
    } catch (e) {
      if (sequence.current === id) setError(problem(e));
    } finally { if (sequence.current === id) setLoading(false); }
  }, []);

  useEffect(() => {
    const ready = window.setTimeout(() => {
      setDark(document.documentElement.dataset.theme === "dark");
      try { setAuto(localStorage.getItem("ultimate.refresh") !== "false"); } catch { /* No storage. */ }
      void refresh();
    }, 0);
    return () => { window.clearTimeout(ready); };
  }, [refresh]);

  useEffect(() => {
    if (!auto && !data?.stats.running) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, data?.stats.running ? 3000 : 30000);
    return () => window.clearInterval(id);
  }, [auto, data?.stats.running, refresh]);

  useEffect(() => {
    window.scrollTo(0, 0);
    document.title = sections[page].title + " · Ultimate";
    const close = () => { setForm(undefined); setRun(undefined); mobile.current?.close(); };
    window.addEventListener("hashchange", close);
    return () => window.removeEventListener("hashchange", close);
  }, [page, slug]);

  const toggleTheme = () => {
    const theme = dark ? "light" : "dark";
    document.documentElement.dataset.theme = theme;
    setDark(!dark); save("theme", theme);
  };
  const setRefresh = (enabled: boolean) => { setAuto(enabled); save("refresh", String(enabled)); };
  const start = (id?: WorkflowId) => setForm({ id });
  const done = (result: Run) => { setForm(undefined); setRun(result); void refresh(); };
  const show = async (result: Run) => {
    setRun(result);
    // Refresh a potentially stale record without replacing a different selection.
    try {
      const detail = await api<{ run: Run }>("runs/" + result.id);
      setRun(prev => prev?.id === detail.run.id && detail.run.updatedAt >= prev.updatedAt ? detail.run : prev);
    } catch (e) { setError(problem(e)); }
  };

  function body(): ReactNode {
    if (page === "settings") return <Settings dark={dark} toggleTheme={toggleTheme} refresh={auto} setRefresh={setRefresh} health={data?.health}/>;
    if (page === "architecture" || page === "learning") return <Guide key={page + slug} architecture={page === "architecture"} slug={slug} start={data ? start : undefined}/>;
    if (!data) return error ?
      <div className="card padded stack-sm">
        <h2>Проверьте сервер Hub</h2><p>Запустите API и обновите данные. Схемы и обучающие материалы доступны без сервера.</p>
        <a className="text-btn" href="#learning">Перейти к обучению<ArrowRight size={14}/></a>
      </div> : <div className="skeleton" role="status" aria-label="Загрузка данных"><div/><div/><div/><div/></div>;
    switch (page) {
      case "overview": return <Overview data={data} start={start} onOpen={show}/>;
      case "automations": return <AutomationGrid items={data.automations} start={start} detailed/>;
      case "agents": return <Agents data={data} start={start}/>;
      case "executions": return <History key={slug} data={data} onOpen={show} initial={slug}/>;
      case "analytics": return <Analytics stats={data.stats} start={start}/>;
      case "knowledge": return <Knowledge documents={data.documents} start={start}/>;
      case "integrations": return <Integrations health={data.health} open={show}/>;
    }
  }

  return <>
    <a className="skip" href="#content" onClick={event => { event.preventDefault(); document.getElementById("content")?.focus(); }}>Перейти к содержимому</a>
    <aside className="sidebar"><Sidebar close={() => mobile.current?.close()} data={data}/></aside>
    <dialog ref={mobile} className="mobile-menu" aria-label="Меню" onClick={e => { if (e.target === e.currentTarget) mobile.current?.close(); }}>
      <Sidebar close={() => mobile.current?.close()} data={data}/>
    </dialog>
    <div className="frame">
      <header className="topbar">
        <div className="crumbs">
          <button type="button" className="icon-btn mobile" aria-label="Открыть меню" onClick={() => mobile.current?.showModal()}><Menu size={21}/></button>
          <a href="#overview" className="desktop">Рабочее пространство</a><ChevronRight size={14} className="desktop"/>
          <strong>{section.title}</strong>
        </div>
        <div className="tools">
          {data && <a className="mode" href="#integrations"><i/>{engineLabel(data.health.engine)}<span> · {aiLabel(data.health.aiMode)}</span></a>}
          <button className="icon-btn" type="button" title="Обновить данные" aria-label="Обновить данные" onClick={refresh} disabled={loading}><RefreshCw size={17} className={loading ? "spin" : ""}/></button>
          <button className="icon-btn" type="button" aria-label={dark ? "Светлая тема" : "Тёмная тема"} title={dark ? "Светлая тема" : "Тёмная тема"} onClick={toggleTheme}>
            {dark ? <Sun size={18}/> : <Moon size={18}/>}
          </button>
          <a href="#learning" className="icon-btn desktop" aria-label="Центр обучения" title="Центр обучения"><CircleHelp size={18}/></a>
        </div>
      </header>
      <main id="content" tabIndex={-1}>
        <div className="page-title">
          <div><h1>{section.title}</h1><p>{section.description}</p></div>
          {data && page !== "settings" && <button className="btn primary start-btn" type="button" onClick={() => start()}><Play size={15} fill="currentColor"/><span>Запустить<span className="desktop"> процесс</span></span></button>}
        </div>
        {error && <Notice>{error} {data && "Показаны последние доступные данные."} <button type="button" className="text-btn" onClick={refresh}>Повторить</button></Notice>}
        <div key={page} className="page-content">{body()}</div>
      </main>
    </div>
    {form && data && <Launch items={data.automations} selected={form.id} health={data.health} onDone={done} onClose={() => setForm(undefined)}/>}
    {run && <RunDetails key={run.id} run={run} close={() => setRun(undefined)} onDone={done}/>}
  </>;
}
