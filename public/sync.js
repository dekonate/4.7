import { getOutbox, removeOp, updateOp, putTask, getAllTasks } from './db.js';

let isSyncing = false;

async function sendOperationToServer(op) {
  const url = op.type === 'CREATE' ? '/api/tasks' : `/api/tasks/${op.taskId}`;

  try {
    let resp;
    if (op.type === 'CREATE') {
      resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(op.payload)
      });
      if (resp.ok) return { ok: true, task: await resp.json() };
    } else if (op.type === 'UPDATE') {
      resp = await fetch(url, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(op.payload)
      });
      if (resp.ok) return { ok: true, task: await resp.json() };
      if (resp.status === 404) {
        const retry = await fetch('/api/tasks', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(op.payload)
        });
        return { ok: retry.ok, task: retry.ok ? await retry.json() : null };
      }
    } else if (op.type === 'DELETE') {
      resp = await fetch(url, { method: 'DELETE' });
      return { ok: resp.ok || resp.status === 404 };
    }

    if (resp.status >= 500) return { ok: false, network: true };
    return { ok: false, status: resp.status };
  } catch {
    return { ok: false, network: true };
  }
}

export async function syncOutbox(onEvent) {
  if (isSyncing || !navigator.onLine) return { skipped: true, sent: 0, errors: 0 };
  isSyncing = true;

  let sent = 0;
  let errors = 0;

  try {
    const queue = await getOutbox();

    for (const op of queue) {
      const res = await sendOperationToServer(op);

      if (!res.ok) {
        if (res.network) {
          op.retries = (op.retries || 0) + 1;
          op.lastAttempt = Date.now();
          await updateOp(op);
          errors++;
          if (onEvent) onEvent(`Сетевая ошибка при ${op.type} (попытка №${op.retries}), ожидание сети`);
        } else {
          await removeOp(op.opId);
          errors++;
          if (onEvent) onEvent(`Ошибка ${res.status} при ${op.type}: операция удалена из очереди`);
        }
        break;
      }

      await removeOp(op.opId);

      if (op.type !== 'DELETE') {
        const tasks = await getAllTasks();
        const local = tasks.find(t => t.id === op.taskId);
        if (local) {
          const stillPending = (await getOutbox()).some(o => o.taskId === op.taskId);
          await putTask({ ...local, ...res.task, syncStatus: stillPending ? 'pending' : 'synced' });
        }
      }

      sent++;
      if (onEvent) onEvent(`Операция ${op.type} доставлена на сервер`);
    }
  } finally {
    isSyncing = false;
  }

  return { skipped: false, sent, errors };
}
