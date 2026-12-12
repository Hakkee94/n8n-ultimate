import { useEffect, useRef, type ReactNode } from "react";
import {
  Activity, AlertCircle, BadgeCheck, CircleCheck, CircleX, FileText, Headphones, Inbox,
  LoaderCircle, Mail, MessageSquareWarning, Search, TrendingUp, X,
} from "lucide-react";
import { statuses, type Status, type WorkflowId } from "./model";

export function Brand() {
  return (
    <a className="brand" href="#overview" aria-label="Ultimate, обзор">
      <svg viewBox="0 0 40 40" width="36" height="36" aria-hidden="true">
        <defs><linearGradient id="brand" x2="1" y2="1">
          <stop stopColor="#9586ff" /><stop offset="1" stopColor="#5847f1" />
        </linearGradient></defs>
        <rect width="40" height="40" rx="12" fill="url(#brand)" />
        <g stroke="white" fill="none" strokeWidth="3.3" strokeLinecap="round">
          <path d="M10 14v8a7 7 0 0 0 14 0v-8"/><path d="M17 11v9a7 7 0 0 0 14 0v-5"/>
        </g>
      </svg>
      <span>Ultimate</span><small>n8n</small>
    </a>
  );
}

const icons = { support: Headphones, sales: TrendingUp, documents: FileText, research: Search, email: Mail, monitor: Activity };
export function ScenarioIcon({ id, small }: { id: WorkflowId; small?: boolean }) {
  const Icon = icons[id] ?? Activity;
  return <span className={"scenario-icon " + id + (small ? " small" : "")}><Icon size={small ? 17 : 22} /></span>;
}
const statusIcon = { running: LoaderCircle, succeeded: CircleCheck, approved: BadgeCheck, failed: AlertCircle, pending_approval: MessageSquareWarning, rejected: CircleX };
export function StatusTag({ status }: { status: Status }) {
  const meta = statuses[status];
  const Icon = statusIcon[status];
  return <span className={"tag " + meta.tint}><Icon className={status === "running" ? "spin" : ""} size={13} />{meta.label}</span>;
}
export function Notice({ children }: { children: ReactNode }) {
  return <div className="notice" role="alert"><AlertCircle size={18}/><div>{children}</div></div>;
}
export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="empty"><Inbox size={29} /><strong>{title}</strong>{children && <div>{children}</div>}</div>;
}
export function Dialog({ children, title, close, drawer = false }: {
  children: ReactNode; title: string; close: () => void; drawer?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = ref.current!;
    element.showModal();
    return () => element.close();
  }, []);
  return (
    <dialog
      ref={ref} className={drawer ? "drawer" : "modal"} aria-label={title}
      onCancel={event => { event.preventDefault(); close(); }}
      onClick={event => { if (event.target === event.currentTarget) close(); }}
    >
      <div className="dialog-content">
        <header className="dialog-header"><h2>{title}</h2><button className="icon-btn" onClick={close} aria-label="Закрыть" type="button"><X size={20}/></button></header>
        {children}
      </div>
    </dialog>
  );
}
