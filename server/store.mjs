import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { guides } from './catalog.mjs';
import { HttpError } from './contract.mjs';

const now = () => new Date().toISOString();
const encode = JSON.stringify;
const decode = JSON.parse;
const runSelect = `SELECT r.*, EXISTS (SELECT 1 FROM runs c WHERE c.parentId=r.id) AS retried FROM runs r`;

function publicRun(row) {
  if (!row) throw new HttpError(404, 'Запуск не найден.');
  const { requestKey, retryLevel, retried, input, output, steps, ...base } = row;
  const result = {
    ...base, input: decode(input), steps: decode(steps),
    canRetry: row.status === 'failed' && !retried && retryLevel < 2,
  };
  if (output) result.output = decode(output);
  for (const key of ['error', 'parentId', 'durationMs']) if (result[key] == null) delete result[key];
  return result;
}

/** One hub process owns one DB. Transactions are synchronous; never await a network call in one. */
export class Store {
  constructor(file) {
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(file, { timeout: 5000 });
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      PRAGMA synchronous = FULL;
      CREATE TABLE IF NOT EXISTS runs (
        id TEXT PRIMARY KEY, workflowId TEXT NOT NULL, input TEXT NOT NULL,
        engine TEXT NOT NULL CHECK(engine IN ('n8n','demo')),
        status TEXT NOT NULL CHECK(status IN ('running','succeeded','pending_approval','approved','rejected','failed')),
        requestKey TEXT UNIQUE, parentId TEXT UNIQUE REFERENCES runs(id), retryLevel INTEGER NOT NULL,
        createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL, durationMs INTEGER,
        steps TEXT NOT NULL DEFAULT '[]', output TEXT, error TEXT
      ) STRICT;
      CREATE INDEX IF NOT EXISTS runs_created ON runs(createdAt DESC);
      CREATE INDEX IF NOT EXISTS runs_status ON runs(status);
      CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY, runId TEXT NOT NULL REFERENCES runs(id),
        type TEXT NOT NULL, createdAt TEXT NOT NULL, details TEXT NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS events_run ON events(runId, id);
      CREATE TABLE IF NOT EXISTS knowledge (id TEXT PRIMARY KEY, title TEXT NOT NULL, text TEXT NOT NULL) STRICT;
      CREATE TABLE IF NOT EXISTS leads (runId TEXT PRIMARY KEY REFERENCES runs(id), data TEXT NOT NULL, createdAt TEXT NOT NULL) STRICT;
      CREATE TABLE IF NOT EXISTS documents (
        runId TEXT PRIMARY KEY REFERENCES runs(id), fileName TEXT NOT NULL, text TEXT NOT NULL, data TEXT NOT NULL, createdAt TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS approvals (
        runId TEXT PRIMARY KEY REFERENCES runs(id), decision TEXT NOT NULL CHECK(decision IN ('approve', 'reject')), createdAt TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS outbox (
        runId TEXT PRIMARY KEY REFERENCES runs(id), kind TEXT NOT NULL, recipient TEXT NOT NULL,
        body TEXT NOT NULL, status TEXT NOT NULL CHECK(status='local_only'), createdAt TEXT NOT NULL
      ) STRICT;
    `);
    this.transaction(() => {
      const insert = this.db.prepare('INSERT OR IGNORE INTO knowledge VALUES (?, ?, ?)');
      for (const { id, title, text } of guides) insert.run(id, title, text);
      // There is no surviving worker after restart. Never re-send a potentially billable operation.
      for (const { id } of this.db.prepare("SELECT id FROM runs WHERE status='running'").all()) {
        this.failInTransaction(id, 'Выполнение прервано перезапуском сервера. Проверьте входные данные и повторите запуск вручную.');
      }
    });
  }

  transaction(work) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  close() { this.db.close(); }

  event(runId, type, details = {}) {
    this.db.prepare('INSERT INTO events(runId,type,createdAt,details) VALUES(?,?,?,?)')
      .run(runId, type, now(), encode(details));
  }

  events(runId) {
    this.run(runId);
    return this.db.prepare('SELECT * FROM events WHERE runId=? ORDER BY id').all(runId)
      .map(e => ({ ...e, details: decode(e.details) }));
  }

  run(id) {
    return publicRun(this.db.prepare(runSelect + ' WHERE r.id=?').get(id));
  }

  list(limit = 100, offset = 0, status = null) {
    const where = status ? ' WHERE r.status=?' : '';
    const args = status ? [status, limit, offset] : [limit, offset];
    return this.db.prepare(runSelect + where + ' ORDER BY r.createdAt DESC,r.rowid DESC LIMIT ? OFFSET ?')
      .all(...args).map(publicRun);
  }

  reserve({ workflowId, input, idempotencyKey }, engine, parentId = null) {
    return this.transaction(() => {
      let retryLevel = 0;
      if (parentId) {
        const previous = this.db.prepare(runSelect + ' WHERE r.parentId=?').get(parentId);
        if (previous) return { run: publicRun(previous), created: false };
        const parent = this.db.prepare(runSelect + ' WHERE r.id=?').get(parentId);
        const first = publicRun(parent);
        if (!first.canRetry) throw new HttpError(409, 'Повтор разрешён только для сбоя, не более двух раз в цепочке.');
        workflowId = first.workflowId;
        input = first.input;
        retryLevel = parent.retryLevel + 1;
      } else if (idempotencyKey) {
        const existing = this.db.prepare(runSelect + ' WHERE r.requestKey=?').get(idempotencyKey);
        if (existing) {
          const run = publicRun(existing);
          if (run.workflowId !== workflowId || !isDeepStrictEqual(run.input, input)) {
            throw new HttpError(409, 'Этот ключ уже использован для другого запроса.');
          }
          return { run, created: false };
        }
      }
      const id = randomUUID();
      const stamp = now();
      this.db.prepare(`INSERT INTO runs
        (id,workflowId,input,engine,status,requestKey,parentId,retryLevel,createdAt,updatedAt)
        VALUES (?,?,?,?,'running',?,?,?,?,?)`)
        .run(id, workflowId, encode(input), engine, idempotencyKey ?? null, parentId, retryLevel, stamp, stamp);
      this.event(id, 'started', { engine, parentId });
      if (parentId) this.event(parentId, 'retry_created', { childId: id });
      return { run: this.run(id), created: true };
    });
  }

  enqueue(runId, kind, recipient, body) {
    this.db.prepare("INSERT INTO outbox VALUES(?,?,?,?,'local_only',?)").run(runId, kind, recipient, body, now());
    this.event(runId, 'queued_locally', { kind });
  }

  // This is the ONLY place domain writes happen. n8n callbacks themselves are side-effect-free.
  complete(id, { output, needsApproval, steps }) {
    return this.transaction(() => {
      const run = this.run(id);
      if (run.status !== 'running') throw new HttpError(409, 'Запуск уже завершён.');
      const stamp = now();
      const status = needsApproval ? 'pending_approval' : 'succeeded';
      const duration = Math.max(0, Date.parse(stamp) - Date.parse(run.createdAt));
      this.db.prepare('UPDATE runs SET status=?,output=?,steps=?,updatedAt=?,durationMs=? WHERE id=?')
        .run(status, encode(output), encode(steps), stamp, duration, id);
      this.event(id, 'processed', { mode: output.ai.mode, fallback: output.ai.fallback ?? null });
      if (run.workflowId === 'sales') {
        this.db.prepare('INSERT INTO leads VALUES (?,?,?)').run(id, encode(output.lead), stamp);
        this.event(id, 'lead_created');
        this.enqueue(id, 'manager_notification', 'local:sales', output.notification);
      } else if (run.workflowId === 'documents') {
        const { fields, valid, documentType, issues } = output;
        this.db.prepare('INSERT INTO documents VALUES (?,?,?,?,?)')
          .run(id, run.input.fileName || 'document.txt', run.input.text, encode({ fields, valid, documentType, issues }), stamp);
        this.event(id, 'document_saved', { valid });
      }
      this.event(id, status);
      return this.run(id);
    });
  }

  failInTransaction(id, error) {
    const run = this.run(id);
    if (run.status !== 'running') return run;
    const stamp = now();
    const duration = Math.max(0, Date.parse(stamp) - Date.parse(run.createdAt));
    this.db.prepare("UPDATE runs SET status='failed',error=?,updatedAt=?,durationMs=?,steps=? WHERE id=?")
      .run(error, stamp, duration, encode([{ name: run.engine === 'n8n' ? 'n8n webhook' : 'Обработка', status: 'failed' }]), id);
    this.event(id, 'failed', { error });
    return this.run(id);
  }

  fail(id, error) {
    return this.transaction(() => this.failInTransaction(id, error));
  }

  decide(id, decision) {
    if (!['approve', 'reject'].includes(decision)) throw new HttpError(400, 'Ожидается approve или reject.');
    return this.transaction(() => {
      const run = this.run(id);
      const status = decision === 'approve' ? 'approved' : 'rejected';
      if (run.status === status) return run;
      if (run.status !== 'pending_approval') throw new HttpError(409, 'Запуск не ожидает решения.');
      const stamp = now();
      this.db.prepare('INSERT INTO approvals VALUES(?,?,?)').run(id, decision, stamp);
      const steps = run.steps.map(step => step.status === 'pending_approval' ? { ...step, status } : step);
      this.db.prepare('UPDATE runs SET status=?,updatedAt=?,steps=? WHERE id=?').run(status, stamp, encode(steps), id);
      this.event(id, status);
      if (decision === 'approve' && ['email', 'support'].includes(run.workflowId)) {
        this.enqueue(id, 'approved_draft', run.input.email || 'local:review', run.output.draft);
      }
      return this.run(id);
    });
  }

  knowledge() { return this.db.prepare('SELECT * FROM knowledge ORDER BY rowid').all(); }
  leads() { return this.db.prepare('SELECT * FROM leads ORDER BY rowid DESC LIMIT 100').all()
    .map(({ data, ...rest }) => ({ ...rest, ...decode(data) })); }
  documents() { return this.db.prepare('SELECT * FROM documents ORDER BY rowid DESC LIMIT 100').all()
    .map(({ data, ...rest }) => ({ ...rest, ...decode(data) })); }
  outbox() { return this.db.prepare('SELECT * FROM outbox ORDER BY rowid DESC LIMIT 100').all(); }

  stats() {
    const s = this.db.prepare(`SELECT count(*) total,
      count(*) FILTER(WHERE status='running') running, count(*) FILTER(WHERE status='failed') failed,
      count(*) FILTER(WHERE status='pending_approval') pending, count(*) FILTER(WHERE status='succeeded') succeeded,
      count(*) FILTER(WHERE status='approved') approved, count(*) FILTER(WHERE status='rejected') rejected,
      coalesce(round(avg(durationMs)),0) avgDurationMs FROM runs`).get();
    const finished = s.total - s.running;
    // Technical success is not business acceptance: pending/rejected drafts were processed correctly.
    s.successRate = finished ? Math.round((finished - s.failed) * 1000 / finished) / 10 : 0;
    s.byWorkflow = this.db.prepare(`SELECT workflowId, count(*) total, count(*) FILTER(WHERE status='failed') failed
      FROM runs GROUP BY workflowId ORDER BY total DESC,workflowId`).all();
    s.daily = this.db.prepare(`SELECT substr(createdAt,1,10) date, count(*) total, count(*) FILTER(WHERE status='failed') failed
      FROM runs GROUP BY date ORDER BY date DESC LIMIT 30`).all().reverse();
    return s;
  }

  incidents() {
    return this.db.prepare(runSelect + " WHERE r.status='failed' ORDER BY r.createdAt DESC LIMIT 10").all()
      .map(row => {
        const { id, workflowId, createdAt, error, canRetry } = publicRun(row);
        return { id, workflowId, createdAt, error, canRetry };
      });
  }
}
