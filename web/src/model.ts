export type WorkflowId = "support" | "sales" | "documents" | "research" | "email" | "monitor";
export type Input = { text: string; email?: string; title?: string; fileName?: string; mimeType?: string };
export type Automation = { id: WorkflowId; name: string; description: string; example: Input; steps: string[] };
export type Engine = "n8n" | "demo";
export type Health = {
  ok: boolean;
  engine: Engine;
  aiMode: "demo" | "ollama" | "openai";
  aiReady: boolean;
  researchLive: boolean;
  storage: string;
};
export type Status = "running" | "succeeded" | "pending_approval" | "approved" | "rejected" | "failed";
export type Source = { id?: string; title?: string; url?: string; excerpt?: string };
export type Output = Record<string, unknown> & {
  ai?: { mode?: string; fallback?: string | boolean };
  summary?: string; draft?: string; sources?: Source[];
};
export type Run = {
  id: string;
  workflowId: WorkflowId;
  status: Status;
  input: Input;
  output?: Output;
  error?: string;
  createdAt: string;
  updatedAt: string;
  durationMs?: number;
  engine: Engine;
  steps?: { name: string; status: string }[];
  parentId?: string;
  canRetry?: boolean;
};
export type Entry = { id: string; title: string; text: string };
export type Stats = {
  total: number; succeeded: number; pending: number; failed: number;
  approved: number; rejected: number; running: number; successRate: number; avgDurationMs: number;
  byWorkflow: { workflowId: WorkflowId; total: number; failed: number }[];
  daily: { date: string; total: number; failed: number }[];
};
export type Snapshot = { health: Health; runs: Run[]; automations: Automation[]; stats: Stats; documents: Entry[] };
export type OpenRun = (run: Run) => void;
export type Start = (id: WorkflowId) => void;

export const scenario = {
  support: { short: "Поддержка", label: "Поддержка клиентов", hint: "Найти ответ в базе знаний и показать источники.", tag: "RAG", input: "Обращение клиента" },
  sales: { short: "Продажи", label: "Продажи", hint: "Оценить заявку, создать лид и уведомить менеджера.", tag: "CRM", input: "Заявка на покупку" },
  documents: { short: "Документы", label: "Обработка документов", hint: "Извлечь поля документа и проверить их перед записью.", tag: "JSON", input: "Текст документа" },
  research: { short: "Исследование", label: "Исследования", hint: "Собрать факты со ссылками и выделить предположения.", tag: "API", input: "Задача исследования" },
  email: { short: "Почта", label: "Почтовый помощник", hint: "Выделить задачи из письма и согласовать ответ.", tag: "HITL", input: "Входящее письмо" },
  monitor: { short: "Мониторинг", label: "Мониторинг", hint: "Разобрать сбои и найти доступные повторы.", tag: "Logs", input: "Задача мониторинга" },
} as const;

export const statuses = {
  running: { label: "В работе", tint: "blue" },
  succeeded: { label: "Готово", tint: "green" },
  pending_approval: { label: "На проверке", tint: "amber" },
  approved: { label: "Одобрено", tint: "green" },
  rejected: { label: "Отклонено", tint: "muted" },
  failed: { label: "Ошибка", tint: "red" },
} as const;

export const engineLabel = (engine: Engine) => engine === "n8n" ? "n8n" : "Демо-движок";
export const aiLabel = (mode?: string) =>
  mode === "ollama" ? "Ollama" : mode === "openai" ? "OpenAI API" : mode === "demo" ? "Без модели" : mode === "rules" ? "Правила" : mode || "Нет данных";

const dateFormat = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
export const formatDate = (date: string) => dateFormat.format(new Date(date));
export function duration(ms?: number | null) {
  if (ms == null) return "—";
  if (ms < 1000) return Math.round(ms) + " мс";
  return new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 }).format(ms / 1000) + " с";
}

export async function api<T>(path: string, data?: unknown): Promise<T> {
  const result = await fetch("/api/" + path, {
    method: data === undefined ? "GET" : "POST",
    body: data === undefined ? undefined : JSON.stringify(data),
    headers: data === undefined ? {} : { "content-type": "application/json" },
    cache: "no-store",
  });
  const json = await result.json();
  if (!result.ok) throw new Error(typeof json?.error === "string" ? json.error : "API не выполнил запрос.");
  return json;
}

export async function fetchSnapshot(): Promise<Snapshot> {
  const [health, { automations }, { runs }, stats, { documents }] = await Promise.all([
    api<Health>("health"), api<{ automations: Automation[] }>("automations"),
    api<{ runs: Run[] }>("runs?limit=100"), api<Stats>("stats"), api<{ documents: Entry[] }>("knowledge"),
  ]);
  return { health, automations, runs, stats, documents };
}
export function problem(error: unknown) {
  if (error instanceof TypeError || error instanceof SyntaxError) return "Сервис недоступен. Проверьте соединение и историю запусков.";
  return error instanceof Error ? error.message : "Не удалось выполнить запрос.";
}
