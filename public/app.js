import {
  getAllTasks, putTask, deleteTaskLocal, replaceAllSyncedTasks,
  enqueueOp, getOutbox
} from './db.js';
import { syncOutbox } from './sync.js';

const listEl  = document.getElementById('task-list');
const formEl  = document.getElementById('task-form');
const netEl   = document.getElementById('net-status');
const queueEl = document.getElementById('queue-count');
const logEl   = document.getElementById('sync-log');

const PRIO_LABELS = { low: 'Низкий', normal: 'Обычный', high: 'Высокий' };

function log(message) {
  const empty = logEl.querySelector('.empty');
  if (empty) empty.remove();

  const time = new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  const div = document.createElement('div');
  div.textContent = `${time} — ${message}`;
  logEl.prepend(div);
}

function renderNetStatus() {
  netEl.textContent = navigator.onLine ? 'Онлайн' : 'Офлайн';
  netEl.className = `badge ${navigator.onLine ? 'online' : 'offline'}`;
}

async function renderQueueCount() {
  queueEl.textContent = (await getOutbox()).length;
}

function renderTask(task) {
  const li = document.createElement('li');
  li.className = `task ${task.done ? 'done' : ''}`;
  li.innerHTML = `
    <label>
      <input type="checkbox" ${task.done ? 'checked' : ''}>
      <span class="title"></span>
    </label>
    <span class="prio"></span>
    <span class="badge ${task.syncStatus === 'synced' ? 'synced' : 'pending'}">
      ${task.syncStatus === 'synced' ? 'Синхронизировано' : 'Ожидает отправки'}
    </span>
    <button class="delete" title="Удалить">✕</button>`;

  li.querySelector('.title').textContent = task.title;
  li.querySelector('.prio').textContent = PRIO_LABELS[task.priority] || 'Обычный';
  li.querySelector('input').addEventListener('change', () => toggleDone(task.id));
  li.querySelector('.delete').addEventListener('click', () => removeTask(task.id));
  return li;
}

async function render() {
  const tasks = await getAllTasks();
  listEl.innerHTML = '';
  if (!tasks.length) {
    listEl.innerHTML = '<li class="empty">Задач пока нет</li>';
    return;
  }
  for (const t of [...tasks].sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))) {
    listEl.appendChild(renderTask(t));
  }
}

async function afterChange() {
  await render();
  await renderQueueCount();
  if (navigator.onLine) runSync();
}

async function addTask(e) {
  e.preventDefault();
  const title = document.getElementById('task-title').value.trim();
  const priority = document.getElementById('task-priority').value;
  if (!title) return;

  const task = {
    id: crypto.randomUUID(),
    title,
    priority,
    done: false,
    updatedAt: new Date().toISOString(),
    syncStatus: 'pending'
  };

  await putTask(task);
  await enqueueOp({ type: 'CREATE', taskId: task.id, payload: task, createdAt: Date.now(), retries: 0 });
  log(`Офлайн-сохранение: «${title}» добавлена в очередь (CREATE)`);

  document.getElementById('task-title').value = '';
  afterChange();
}

async function toggleDone(id) {
  const tasks = await getAllTasks();
  const task = tasks.find(t => t.id === id);
  if (!task) return;

  const updated = { ...task, done: !task.done, updatedAt: new Date().toISOString(), syncStatus: 'pending' };
  await putTask(updated);
  await enqueueOp({ type: 'UPDATE', taskId: id, payload: updated, createdAt: Date.now(), retries: 0 });
  log(`Офлайн-сохранение: «${updated.title}» — статус «${updated.done ? 'выполнена' : 'в работе'}» (UPDATE)`);

  afterChange();
}

async function removeTask(id) {
  await deleteTaskLocal(id);
  await enqueueOp({ type: 'DELETE', taskId: id, payload: null, createdAt: Date.now(), retries: 0 });
  log('Офлайн-сохранение: задача удалена (DELETE)');

  afterChange();
}

async function runSync() {
  const res = await syncOutbox(log);
  if (res.skipped) return;

  if (res.sent) log(`Сеть доступна: отправлено ${res.sent}, ошибок ${res.errors}`);
  await renderQueueCount();
  await render();
  await refreshFromServer();
}

async function refreshFromServer() {
  if (!navigator.onLine) return;
  try {
    const resp = await fetch('/api/tasks');
    if (!resp.ok) return;
    await replaceAllSyncedTasks(await resp.json());
    await render();
  } catch {
  }
}

window.addEventListener('online', () => {
  renderNetStatus();
  log('Сеть восстановлена: запускаю синхронизацию');
  runSync();
});
window.addEventListener('offline', () => {
  renderNetStatus();
  log('Соединение потеряно: работаем локально');
});

document.getElementById('sync-btn').addEventListener('click', runSync);
formEl.addEventListener('submit', addTask);

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js');
}

renderNetStatus();
(async () => {
  await render();
  await renderQueueCount();
  if (navigator.onLine) await runSync();
})();
