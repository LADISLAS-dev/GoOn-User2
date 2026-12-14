import api from './api';

const unwrap = (response) => response?.data?.data ?? response?.data ?? null;

export const getMyEnterpriseOverview = async () => {
  const response = await api.get('/enterprise/me/360');
  return unwrap(response);
};

export const askEnterpriseCopilot = async (question) => {
  const response = await api.post('/enterprise/me/copilot', { question: String(question || '').trim() });
  return unwrap(response);
};

export const getMyEnterpriseGoals = async (status) => {
  const response = await api.get('/enterprise/me/goals', { params: status ? { status } : undefined });
  return unwrap(response) || [];
};

export const createMyEnterpriseGoal = async ({ title, metric = 'orders', targetValue, deadline }) => {
  const response = await api.post('/enterprise/me/goals', {
    title: String(title || '').trim(),
    metric,
    targetValue: Number(targetValue),
    ...(deadline ? { deadline } : {}),
  });
  return unwrap(response);
};

export const syncMyEnterpriseGoals = async () => {
  const response = await api.post('/enterprise/me/goals/sync');
  return unwrap(response);
};

export const getMyEnterpriseExport = async (format = 'json') => {
  const safeFormat = ['json', 'csv', 'pdf'].includes(String(format)) ? String(format) : 'json';
  const response = await api.get('/enterprise/me/export', {
    params: { format: safeFormat },
    responseType: safeFormat === 'pdf' ? 'arraybuffer' : 'text',
  });
  return response?.data;
};
