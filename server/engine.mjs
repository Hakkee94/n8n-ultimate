import { isDeepStrictEqual } from 'node:util';
import { processTask } from './workflows.mjs';
import { HttpError, onlyKeys, readJson, routeFor, webhookToken } from './contract.mjs';

class EngineFailure extends Error {}

function webhookFailure(status) {
  if ([401, 403].includes(status)) return 'n8n: отказ доступа (' + status + '). Сверьте JWT-ключ и время на серверах.';
  if (status === 404) return 'n8n: webhook не найден (404). Проверьте импорт и публикацию процесса.';
  if (status === 502) return 'n8n: не получен корректный результат обработки (502). Проверьте обратный вызов Hub.';
  return 'n8n: процесс вернул HTTP ' + status + '. Проверьте журнал выполнения.';
}

/** An authenticated callback is valid only for a currently dispatched, matching run.
 * Cache the promise (not just the result) to avoid two model calls when callbacks race.
 * Domain writes wait for n8n to validate and return the exact same result. */
export class Engine {
  constructor(config, store) {
    this.config = config;
    this.store = store;
    this.pending = new Map();
  }

  callback(body) {
    onlyKeys(body, ['runId', 'workflowId', 'input', 'context']);
    const { runId, workflowId, input, context } = body;
    const slot = this.pending.get(runId);
    if (!slot || slot.run.workflowId !== workflowId || !isDeepStrictEqual(slot.run.input, input)) {
      throw new HttpError(409, 'Обратный вызов не соответствует активному запуску.');
    }
    const route = routeFor(workflowId, input);
    if (context !== undefined) {
      onlyKeys(context, ['route']);
      if (context.route !== route) throw new HttpError(409, 'Маршрут обработки не совпал.');
    }
    if (!slot.task) {
      this.store.event(runId, 'callback_authorized', { route });
      slot.task = processTask(slot.run, this.config, this.store, route)
        .then(result => (slot.result = JSON.parse(JSON.stringify(result))));
    }
    return slot.task;
  }

  async dispatch(run) {
    const { n8nBase, secret, webhookTimeout } = this.config;
    const signal = AbortSignal.timeout(webhookTimeout);
    const slot = { run };
    this.pending.set(run.id, slot);
    try {
      const response = await (this.config.fetch || fetch)(n8nBase + '/webhook/ultimate-' + run.workflowId, {
        method: 'POST', signal, redirect: 'error',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + webhookToken(secret, run.id, run.workflowId) },
        body: JSON.stringify({ runId: run.id, workflowId: run.workflowId, input: run.input }),
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new EngineFailure(webhookFailure(response.status));
      }
      const result = await readJson(response.body);
      if (!slot.result || !isDeepStrictEqual(result, slot.result)) {
        throw new EngineFailure('n8n: результат не совпадает с проверенным ответом обработчика.');
      }
      const stage = response.headers.get('x-hub-stage');
      if (stage && stage !== (result.needsApproval ? 'pending_approval' : 'succeeded')) {
        throw new EngineFailure('n8n: статус проверки не согласуется с результатом.');
      }
      return slot.result;
    } catch (error) {
      if (error instanceof EngineFailure) throw error;
      if (signal.aborted) throw new EngineFailure('n8n: истекло время ожидания. Повторите вручную после проверки журнала.');
      if (error instanceof HttpError) throw new EngineFailure('n8n: неверный формат ответа webhook.');
      throw new EngineFailure('n8n недоступен. Проверьте запуск сервиса и адрес webhook.');
    } finally {
      this.pending.delete(run.id);
    }
  }

  async start(request, parentId) {
    const { run, created } = this.store.reserve(request, this.config.engine, parentId);
    if (!created) return run;
    try {
      const result = run.engine === 'demo'
        ? await processTask(run, this.config, this.store)
        : await this.dispatch(run);
      return this.store.complete(run.id, result);
    } catch (error) {
      return this.store.fail(run.id, error instanceof EngineFailure
        ? error.message : 'Не удалось обработать или сохранить результат. Проверьте данные и хранилище.');
    }
  }
}
