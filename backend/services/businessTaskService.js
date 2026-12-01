const TASK_STATUSES = new Set(['todo', 'in_progress', 'blocked', 'done', 'cancelled']);
const TASK_PRIORITIES = new Set(['low', 'normal', 'high', 'urgent']);

function invalidTask(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

function normalizeBusinessTask(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw invalidTask('Les informations de la tâche sont invalides.');
  }
  const title = String(input.title || '').trim().slice(0, 120);
  if (!title) throw invalidTask('Le titre de la tâche est obligatoire.');

  const status = String(input.status || 'todo').trim().toLowerCase();
  if (!TASK_STATUSES.has(status)) throw invalidTask('Le statut de la tâche est invalide.');
  const priority = String(input.priority || 'normal').trim().toLowerCase();
  if (!TASK_PRIORITIES.has(priority)) throw invalidTask('La priorité de la tâche est invalide.');

  let dueAt = null;
  if (input.dueAt) {
    dueAt = new Date(input.dueAt);
    if (!Number.isFinite(dueAt.getTime())) throw invalidTask('La date d’échéance est invalide.');
  }

  const assigneeId = String(input.assigneeId || '').trim();
  if (assigneeId && !/^[a-f\d]{24}$/i.test(assigneeId)) {
    throw invalidTask('Le responsable de la tâche est invalide.');
  }

  let completedAt = null;
  if (status === 'done') {
    completedAt = input.completedAt ? new Date(input.completedAt) : new Date();
    if (!Number.isFinite(completedAt.getTime())) throw invalidTask('La date de réalisation est invalide.');
  }

  return {
    title,
    description: String(input.description || '').trim().slice(0, 2000),
    status,
    priority,
    dueAt,
    assigneeId: assigneeId || null,
    completedAt,
  };
}

module.exports = {
  TASK_PRIORITIES,
  TASK_STATUSES,
  normalizeBusinessTask,
};