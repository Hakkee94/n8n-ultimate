import { useRef, useState, type FormEvent } from "react";
import { ArrowRight, FileUp, LoaderCircle, Play, RotateCcw, ShieldCheck } from "lucide-react";
import { aiLabel, api, engineLabel, problem, scenario, type Health, type Automation, type Input, type Run, type WorkflowId } from "./model";
import { Dialog, Notice, ScenarioIcon } from "./Widgets";

const formats: Record<string, string> = { txt: "text/plain", md: "text/markdown", csv: "text/csv", json: "application/json" };
const max = 32_000;

export function Launch({ items, selected, health, onClose, onDone }: {
  items: Automation[];
  selected?: WorkflowId;
  health: Health;
  onClose: () => void;
  onDone: (run: Run) => void;
}) {
  const [id, setId] = useState(selected);
  const item = items.find(row => row.id === id);
  const [busy, setBusy] = useState(false);
  return (
    <Dialog title={item ? "Запуск процесса" : "Выберите процесс"} close={() => !busy && onClose()}>
      {item ? (
        <LaunchForm item={item} health={health} busy={busy} setBusy={setBusy} onDone={onDone} choose={() => setId(undefined)}/>
      ) : (
        <div className="picker">
          {items.map(row => (
            <button type="button" className="picker-row" key={row.id} onClick={() => setId(row.id)}>
              <ScenarioIcon id={row.id}/><span><strong>{row.name}</strong><small>{scenario[row.id].hint}</small></span><ArrowRight size={17} />
            </button>
          ))}
        </div>
      )}
    </Dialog>
  );
}

function LaunchForm({ item, health, busy, setBusy, onDone, choose }: {
  item: Automation; health: Health; busy: boolean; setBusy: (busy: boolean) => void; onDone: (run: Run) => void; choose: () => void;
}) {
  const [input, setInput] = useState<Input>(item.example);
  const [error, setError] = useState("");
  const [showSteps, setShowSteps] = useState(false);
  const [reading, setReading] = useState(false);
  const last = useRef({ key: "", body: "" });
  const doc = item.id === "documents";
  const update = (patch: Partial<Input>) => { setInput(prev => ({ ...prev, ...patch })); setError(""); };

  async function loadFile(file?: File) {
    if (!file) return;
    setReading(true);
    try {
      const ext = file.name.split(".").at(-1)?.toLowerCase() || "";
      if (!Object.hasOwn(formats, ext) || !file.name.includes(".")) throw new Error("Подойдут TXT, MD, CSV или JSON. Для PDF скопируйте текст в поле ниже.");
      if (file.size > 4 * max) throw new Error("Слишком большой файл. Лимит: 32 000 символов.");
      const text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
      if (text.length > max) throw new Error("В документе больше 32 000 символов.");
      if (!text.trim() || text.includes("\u0000")) throw new Error("Нужен непустой текстовый файл в UTF-8.");
      update({ fileName: file.name, mimeType: formats[ext], text });
    } catch (e) {
      setError(e instanceof TypeError ? "Не удалось прочитать файл. Сохраните его в UTF-8." : problem(e));
    } finally { setReading(false); }
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || reading || !input.text.trim()) return;
    setError("");
    setBusy(true);
    try {
      // A transport failure can mean a successful execution. Keep the key for an unchanged retry.
      const body = JSON.stringify(input);
      if (last.current.body !== body) last.current = { body, key: crypto.randomUUID() };
      const { run } = await api<{ run: Run }>("runs", { workflowId: item.id, input, idempotencyKey: last.current.key });
      onDone(run);
    } catch (e) {
      setError(problem(e));
    } finally { setBusy(false); }
  }
  return (
    <form onSubmit={submit}>
      <fieldset className="form-body" disabled={busy || reading}>
        <div className="between">
          <div className="line"><ScenarioIcon id={item.id}/><div><h3>{item.name}</h3><span className="muted">{engineLabel(health.engine)} · {aiLabel(health.aiMode)}</span></div></div>
          <button type="button" className="text-btn" onClick={choose}>Сменить</button>
        </div>
        <p>{item.description}</p>
        {item.id === "email" && (
          <div className="form-row">
            <label>Отправитель<input type="email" placeholder="name@example.org" maxLength={254} value={input.email ?? ""} onChange={e => update({ email: e.target.value })}/></label>
            <label>Тема<input maxLength={240} value={input.title ?? ""} onChange={e => update({ title: e.target.value })}/></label>
          </div>
        )}
        {doc && <label className="upload">
          <FileUp size={21}/><span>{reading ? "Чтение…" : "Загрузить файл"}<small>TXT, MD, CSV, JSON · UTF-8 · до 32 000 символов</small></span>
          <input type="file" accept=".txt,.md,.csv,.json" onChange={e => { void loadFile(e.target.files?.[0]); e.target.value = ""; }}/>
        </label>}
        <div className="input-group">
          <div className="between">
            <label htmlFor="launch-text">{scenario[item.id].input}</label>
            <button type="button" className="text-btn" onClick={() => { setInput(item.example); setError(""); }}><RotateCcw size={13}/>Вернуть пример</button>
          </div>
          <textarea id="launch-text" value={input.text} required rows={doc ? 7 : 5} placeholder="Введите текст…" onChange={e => update({ text: e.target.value })}/>
          <div className="between subline">
            <small>{doc && input.fileName}</small><small className={input.text.length > max ? "danger" : ""}>{input.text.length.toLocaleString("ru-RU")} / 32 000</small>
          </div>
        </div>
        <div className="safety"><ShieldCheck size={17}/><span>
          {health.aiMode === "openai" && health.aiReady ? "Включён облачный API. Текст может уйти провайдеру, запрос может быть платным. " : ""}
          {health.aiMode === "demo" ? "Вместо модели работают правила. " : !health.aiReady ? "Модель не настроена. " : ""}
          Данные сохраняются в журнале. Письма и уведомления остаются внутри стенда.
        </span></div>
        {error && <Notice>{error}</Notice>}
      </fieldset>
      {showSteps && <ol className="form-steps">{item.steps.map(name => <li key={name}>{name}</li>)}</ol>}
      <footer className="dialog-actions">
        <button type="button" className="text-btn" aria-expanded={showSteps} onClick={() => setShowSteps(!showSteps)}>Этапы процесса</button>
        <button type="submit" className="btn primary" disabled={busy || reading || !input.text.trim() || input.text.length > max}>
          {busy ? <><LoaderCircle className="spin" size={16}/>Выполняется…</> : <><Play size={15} fill="currentColor"/>Запустить</>}
        </button>
      </footer>
    </form>
  );
}
