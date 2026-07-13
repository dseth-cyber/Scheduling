import axios from 'axios';

const client = axios.create({ baseURL: '/api' });

// Attach the stored token to every request.
client.interceptors.request.use(config => {
  const token = localStorage.getItem('token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// A 401 means the token is missing/expired — drop it and let App.jsx's
// auth check redirect to the login screen on next render.
client.interceptors.response.use(
  res => res,
  err => {
    if (err.response?.status === 401) {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      window.dispatchEvent(new Event('auth:logout'));
    }
    return Promise.reject(err);
  }
);

async function req(method, path, body) {
  try {
    const res = await client.request({ method, url: path, data: body });
    return res.data;
  } catch (err) {
    throw new Error(err.response?.data?.error || err.message || 'Request failed');
  }
}

export const login          = (username, password) => req('POST', '/auth/login', { username, password });
export const getMe          = ()       => req('GET',    '/auth/me');
export const logout         = ()       => req('POST',   '/auth/logout');
export const changePassword = (currentPassword, newPassword) =>
  req('POST', '/auth/change-password', { currentPassword, newPassword });
export const updateLanguage = language => req('PUT', '/auth/language', { language });

export const getUsers       = ()       => req('GET',    '/users');
export const createUser     = d        => req('POST',   '/users', d);
export const updateUser     = (id, d)  => req('PUT',    `/users/${id}`, d);
export const deleteUser     = id       => req('DELETE', `/users/${id}`);

export const getJobs        = ()       => req('GET',    '/jobs');
export const createJob      = d        => req('POST',   '/jobs', d);
export const updateJob      = (id, d)  => req('PUT',    `/jobs/${id}`, d);
export const deleteJob      = id       => req('DELETE', `/jobs/${id}`);
export const reorderJobs    = order    => req('PUT',    '/jobs/reorder', { order });

export const getMachines    = ()       => req('GET',    '/machines');
export const createMachine  = d        => req('POST',   '/machines', d);
export const updateMachine  = (id, d)  => req('PUT',    `/machines/${id}`, d);
export const deleteMachine  = id       => req('DELETE', `/machines/${id}`);

export const getDowntime    = ()       => req('GET',    '/downtime');
export const createDowntime = d        => req('POST',   '/downtime', d);
export const deleteDowntime = id       => req('DELETE', `/downtime/${id}`);

export const getConfig      = ()       => req('GET',    '/config');
export const updateConfig   = d        => req('PUT',    '/config', d);

export const downloadTemplate = async () => {
  const res = await client.get('/jobs/template', { responseType: 'blob' });
  return res.data;
};

export const getSchedule    = ()       => req('GET',    '/schedule');
export const genSchedule    = ()       => req('POST',   '/schedule/generate');
export const moveEntry      = (eid, t, mid) => req('PUT', '/schedule/move', { entry_id: eid, new_start_time: t, machine_id: mid });
export const lockEntry      = (id, v)  => req('PUT',    `/schedule/lock/${id}`, { is_locked: v });

export const getNotifications    = ()       => req('GET',    '/notifications');
export const readAllNotifications = ()       => req('POST',   '/notifications/read-all');

export const getAuditLogs     = params => req('GET', '/audit-logs' + qs(params));
export const getAuditLogsMeta = ()     => req('GET', '/audit-logs/meta');
export const getAuditStats    = params => req('GET', '/audit-logs/stats' + qs(params));
export const exportAuditLogs  = async params => {
  const res = await client.get('/audit-logs/export' + qs(params), { responseType: 'blob' });
  return res.data;
};
function qs(params) {
  const p = new URLSearchParams(Object.entries(params || {}).filter(([, v]) => v !== '' && v != null));
  const s = p.toString();
  return s ? `?${s}` : '';
}

// Endpoints that need the raw fetch API (file upload / file download) stay on
// fetch directly in their components (JobOrders.jsx) since axios adds little
// value there and those call sites already attach the token themselves.
