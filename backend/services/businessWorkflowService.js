const WORKFLOW_PRIORITIES = new Set(['low', 'normal', 'high', 'urgent']);
const MAX_WORKFLOW_STEPS = 12;

function invalidWorkflow(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

function normalizeBusinessWorkflow(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw invalidWorkflow('Les informations du workflow sont invalides.');
  }
  const title = String(input.title || '').trim().slice(0, 100);
  if (!title) throw invalidWorkflow('Le titre du workflow est obligatoire.');
  if (!Array.isArray(input.steps) || input.steps.length < 1 || input.steps.length > MAX_WORKFLOW_STEPS) {
    throw invalidWorkflow(`Un workflow doit contenir de 1 à ${MAX_WORKFLOW_STEPS} étapes.`);
  }

  const steps = input.steps.map((step) => {
    const stepTitle = String(step?.title || '').trim().slice(0, 120);
    const priority = String(step?.priority || 'normal').trim().toLowerCase();
    const dueOffsetDays = Number(step?.dueOffsetDays || 0);
    if (!stepTitle) throw invalidWorkflow('Chaque étape doit avoir un titre.');
    if (!WORKFLOW_PRIORITIES.has(priority)) throw invalidWorkflow('La priorité d’une étape est invalide.');
    if (!Number.isInteger(dueOffsetDays) || dueOffsetDays < 0 || dueOffsetDays > 365) {
      throw invalidWorkflow('Le délai d’une étape doit être compris entre 0 et 365 jours.');
    }
    return {
      title: stepTitle,
      description: String(step?.description || '').trim().slice(0, 500),
      priority,
      dueOffsetDays,
    };
  });

  return {
    title,
    description: String(input.description || '').trim().slice(0, 600),
    steps,
  };
}

module.exports = {
  MAX_WORKFLOW_STEPS,
  normalizeBusinessWorkflow,
};