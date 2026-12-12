import { useState } from "react";
import { ArrowDown, ArrowRight, BookOpen, Bot, ChevronRight, CircleCheck, Code2, Database, GitBranch, GraduationCap, ListTree, Play, Search, UserCheck, Webhook, type LucideIcon } from "lucide-react";
import content from "../../docs/learning.json";
import { aiLabel, scenario, type Snapshot, type Start, type WorkflowId } from "./model";
import { Empty, ScenarioIcon } from "./Widgets";

type Lesson = typeof content.workflows[number] & { links?: Partial<Record<string, string[]>> };
const kinds: Record<string, { icon: LucideIcon; title: string }> = {
  trigger: { icon: Webhook, title: "Триггер" },
  logic: { icon: GitBranch, title: "Логика" },
  storage: { icon: Database, title: "Хранилище" },
  ai: { icon: Bot, title: "Обработка данных" },
  human: { icon: UserCheck, title: "Проверка человеком" },
  response: { icon: CircleCheck, title: "Ответ" },
};
function WorkflowTabs({ section, selected, glossary }: { section: string; selected: string; glossary?: boolean }) {
  return (
    <nav className="tabs" aria-label="Выбор процесса">
      {content.workflows.map(row => (
        <a key={row.id} href={"#" + section + "/" + row.id} aria-current={row.id === selected ? "page" : undefined}>
          {scenario[row.id as WorkflowId].short}
        </a>
      ))}
      {glossary && <a href="#learning/glossary" aria-current={selected === "glossary" ? "page" : undefined}><BookOpen size={15}/>Словарь</a>}
    </nav>
  );
}

function NodeExplorer({ lesson }: { lesson: Lesson }) {
  const [trail, setTrail] = useState([lesson.steps[0].node]);
  const index = Math.max(0, lesson.steps.findIndex(step => step.node === trail.at(-1)));
  const current = lesson.steps[index];
  const next = lesson.links?.[current.node] ?? [];
  const kind = kinds[current.kind] ?? kinds.logic;
  return (
    <section className="card explorer">
      <div className="nodes">
        <h3>Узлы n8n <span className="count">{lesson.steps.length}</span></h3>
        {lesson.steps.map(step => {
          const Icon = (kinds[step.kind] ?? kinds.logic).icon;
          return <button type="button" className={"node-row" + (current.node === step.node ? " active" : "")} key={step.node}
            onClick={() => setTrail([step.node])} aria-pressed={current.node === step.node}>
            <Icon size={16}/>{step.node}<ChevronRight size={14}/>
          </button>;
        })}
      </div>
      <div className="node-info">
        <div className="node-body" aria-live="polite">
          <span className="big-icon"><kind.icon size={25}/></span>
          <small>{kind.title}</small><h2>{current.node}</h2><p>{current.why}</p>
          {lesson.links && <div className="branches">
            {next.length ? <><ArrowDown size={18}/><h3>Следующий узел</h3></> : <h3>Конец этой ветки</h3>}
            {next.map((name, i) => <button key={name} type="button" className="btn"
              onClick={() => setTrail([...trail, name])}>
              {next.length > 1 && <small>{current.node === "Process task" ? (i ? "Ошибка" : "Ответ") : (i ? "Нет" : "Да")}</small>}
              {name}<ArrowRight size={15}/>
            </button>)}
          </div>}
          {trail.length > 1 && <button type="button" className="text-btn" onClick={() => setTrail(trail.slice(0, -1))}>Назад: {trail.at(-2)}</button>}
          {!lesson.links && <button type="button" className="text-btn" onClick={() => setTrail([lesson.steps[(index + 1) % lesson.steps.length].node])}>Следующая карточка <ArrowRight size={15}/></button>}
        </div>
        {trail.length > 1 && <p className="trail">{trail.join(" → ")}</p>}
      </div>
    </section>
  );
}

function Glossary() {
  const [term, setTerm] = useState("");
  const entries = content.glossary.filter(entry => (entry.term + " " + entry.meaning).toLowerCase().includes(term.trim().toLowerCase()));
  return <section className="card padded">
    <div className="between glossary-head">
      <h2>Словарь · {entries.length}</h2>
      <label className="search"><Search size={16}/><input aria-label="Найти термин" type="search" placeholder="Например, RAG" value={term} onChange={e => setTerm(e.target.value)}/></label>
    </div>
    {entries.length ? <dl className="glossary">{entries.map(entry => (
      <div key={entry.term}><dt>{entry.term}</dt><dd>{entry.meaning}</dd></div>
    ))}</dl> : <Empty title="Термин не найден">Попробуйте другое слово.</Empty>}
  </section>;
}

export function Guide({ architecture, slug, start }: { architecture: boolean; slug?: string; start?: Start }) {
  const lesson = content.workflows.find(row => row.id === slug) ?? content.workflows[0];
  const id = lesson.id as WorkflowId;
  const glossary = !architecture && slug === "glossary";
  return (
    <div className="stack">
      <WorkflowTabs section={architecture ? "architecture" : "learning"} selected={glossary ? "glossary" : id} glossary={!architecture}/>
      {glossary ? <Glossary/> : <>
        <section className="card padded stack-sm">
          <div className="between">
            <div className="line"><ScenarioIcon id={id}/><h2>{lesson.title}</h2></div>
            {start && <button className="btn small" type="button" onClick={() => start(id)}><Play size={14}/>Запустить</button>}
          </div>
          <p>{lesson.business}</p>
          <div className="input-output"><div><h3>Вход</h3><p>{lesson.input}</p></div><ArrowRight size={18}/><div><h3>Результат</h3><p>{lesson.output}</p></div></div>
        </section>
        {architecture ? <>
          <NodeExplorer key={id} lesson={lesson}/>
          <div className="info-copy"><ListTree size={17}/><p>Это схема экспортированного процесса n8n, а не журнал конкретного запуска. Демо-движок выполняет обработку в Hub, минуя n8n.</p></div>
          <a className="text-btn" href={"#learning/" + id}>Как проверить этот сценарий <ArrowRight size={15}/></a>
        </> : <>
          <section className="card padded">
            <div className="between"><h2>Что делают узлы</h2><a className="text-btn" href={"#architecture/" + id}>Схема<ArrowRight size={15}/></a></div>
            <p className="small-copy">В списке есть альтернативные ветки. Не все узлы срабатывают за один запуск.</p>
            <div className="lesson-steps">{lesson.steps.map(step => (
              <details className="fold" key={step.node}>
                <summary>{step.node}</summary>
                <p>{step.why}</p>
              </details>
            ))}</div>
          </section>
          <div className="pair">
            <article className="card padded"><h3><Bot size={18}/>Где помогает ИИ</h3><p>{lesson.ai}</p></article>
            <article className="card padded"><h3><Code2 size={18}/>Что решает код</h3><p>{lesson.logic}</p></article>
          </div>
          <section className="card padded stack-sm">
            <h2>Сбои и проверка</h2><p>{lesson.errors}</p>
            <div className="practice"><strong>Попробуйте сами</strong><p>{lesson.check}</p></div>
          </section>
          <section className="card padded">
            <h2><GraduationCap size={21}/>На собеседовании</h2>
            <div className="lesson-steps">{lesson.interview.map(item => (
              <details className="fold" key={item.q}><summary>{item.q}</summary><p>{item.a}</p></details>
            ))}</div>
          </section>
        </>}
      </>}
    </div>
  );
}

export function Agents({ data, start }: { data: Snapshot; start: Start }) {
  const agents = data.automations.filter(row => row.id !== "monitor");
  return (
    <div className="stack">
      <div className="info-copy"><Bot size={19}/><p>
        <strong>{aiLabel(data.health.aiMode)}. </strong>
        {data.health.aiMode === "demo" ? "Сейчас запущены локальные правила без вызовов LLM." : data.health.aiReady ? "Модель настроена. Результат каждого вызова виден в запуске." : "Настройка неполная. Используются резервные правила."}
        {" "}Это ограниченные роли внутри процессов. Модель не отправляет письма, не меняет базу и не выбирает произвольные адреса. Мониторинг выполняется кодом.
      </p></div>
      {agents.map(item => {
        const last = data.runs.find(run => run.workflowId === item.id && run.output?.ai);
        const lesson = content.workflows.find(row => row.id === item.id);
        return <article className="card padded agent" key={item.id}>
          <div className="between">
            <div className="line"><ScenarioIcon id={item.id}/><h2>{item.name}</h2></div>
            <button type="button" className="btn small" onClick={() => start(item.id)}><Play size={13}/>Проверить</button>
          </div>
          <p>{lesson?.ai}</p>
          <div className="between">
            <small>{last ? "Последний результат: " + aiLabel(last.output?.ai?.mode) + (last.output?.ai?.fallback ? " · резервный режим" : "") : "Нет результатов в последних запусках"}</small>
            <a className="text-btn" href={"#learning/" + item.id}>Ограничения<ArrowRight size={14}/></a>
          </div>
        </article>;
      })}
    </div>
  );
}
