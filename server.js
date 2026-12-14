const express = require('express');
const fs = require('fs');
const path = require('path');

const DATA_FILE = path.join(__dirname, 'data', 'tasks.json');
const app = express();

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

function readTasks() {
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  } catch {
    return [];
  }
}

function writeTasks(tasks) {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  fs.writeFileSync(DATA_FILE, JSON.stringify(tasks, null, 2));
}

app.get('/api/tasks', (req, res) => {
  res.json(readTasks());
});

app.post('/api/tasks', (req, res) => {
  const { id, title, priority, done, updatedAt } = req.body;
  if (!id || typeof title !== 'string' || title.trim() === '') {
    return res.status(400).json({ error: 'Обязательны id и title' });
  }
  const tasks = readTasks();
  const existing = tasks.find(t => t.id === id);
  if (existing) {
    return res.status(200).json(existing);
  }
  const task = {
    id,
    title: title.trim(),
    priority: priority || 'normal',
    done: !!done,
    updatedAt: updatedAt || new Date().toISOString()
  };
  tasks.push(task);
  writeTasks(tasks);
  res.status(201).json(task);
});

app.patch('/api/tasks/:id', (req, res) => {
  const tasks = readTasks();
  const task = tasks.find(t => t.id === req.params.id);
  if (!task) return res.status(404).json({ error: 'Задача не найдена' });

  const { title, priority, done, updatedAt } = req.body;
  if (typeof title === 'string' && title.trim()) task.title = title.trim();
  if (typeof priority === 'string') task.priority = priority;
  if (typeof done === 'boolean') task.done = done;
  if (typeof updatedAt === 'string') task.updatedAt = updatedAt;

  writeTasks(tasks);
  res.json(task);
});

app.delete('/api/tasks/:id', (req, res) => {
  const tasks = readTasks();
  const idx = tasks.findIndex(t => t.id === req.params.id);
  if (idx !== -1) {
    tasks.splice(idx, 1);
    writeTasks(tasks);
  }
  res.status(204).end();
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Сервер запущен: http://localhost:${PORT}`));
