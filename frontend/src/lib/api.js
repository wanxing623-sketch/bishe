const TOKEN_KEY = 'zx_token'
const USER_KEY = 'zx_user'

export function getToken() {
  return localStorage.getItem(TOKEN_KEY) || ''
}

export function setSession(token, user) {
  localStorage.setItem(TOKEN_KEY, token)
  localStorage.setItem(USER_KEY, JSON.stringify(user || {}))
}

export function getUser() {
  try {
    return JSON.parse(localStorage.getItem(USER_KEY) || '{}')
  } catch {
    return {}
  }
}

export function clearSession() {
  localStorage.removeItem(TOKEN_KEY)
  localStorage.removeItem(USER_KEY)
}

export class ApiError extends Error {
  constructor(message, status, code) {
    super(message)
    this.status = status
    this.code = code
  }
}

async function request(path, { method = 'GET', body, headers = {}, raw = false } = {}) {
  const finalHeaders = { ...headers }
  const token = getToken()
  if (token) finalHeaders.Authorization = `Bearer ${token}`

  let payload = body
  if (body && !(body instanceof FormData)) {
    finalHeaders['Content-Type'] = 'application/json'
    payload = JSON.stringify(body)
  }

  let res
  try {
    res = await fetch(`/api${path}`, { method, body: payload, headers: finalHeaders })
  } catch {
    throw new ApiError('网络开小差了，请确认后端已启动', 0, -1)
  }

  if (!raw && res.status === 204) return null
  const text = await res.text()
  let json = null
  try {
    json = text ? JSON.parse(text) : null
  } catch {
    throw new ApiError('服务返回了无法解析的内容', res.status, -1)
  }

  if (res.status === 401) {
    clearSession()
    if (!location.pathname.startsWith('/login')) {
      location.href = `/login?next=${encodeURIComponent(location.pathname)}`
    }
  }

  if (!res.ok || (json && json.code !== 0)) {
    throw new ApiError(json?.message || json?.detail || '请求失败', res.status, json?.code ?? res.status)
  }
  return json?.data ?? null
}

export const api = {
  get: (path) => request(path),
  post: (path, body) => request(path, { method: 'POST', body }),
  put: (path, body) => request(path, { method: 'PUT', body }),
  patch: (path, body) => request(path, { method: 'PATCH', body }),
  del: (path) => request(path, { method: 'DELETE' }),

  login: (username, password) => request('/auth/login', { method: 'POST', body: { username, password } }),
  register: (payload) => request('/auth/register', { method: 'POST', body: payload }),
  me: () => request('/auth/me'),
  meta: () => request('/meta'),

  profile: () => request('/profile'),
  saveProfile: (payload) => request('/profile', { method: 'PUT', body: payload }),

  overview: () => request('/stats/overview'),
  wasteStats: (period = 'month') => request(`/stats/waste?period=${period}`),
  intake: (days = 14) => request(`/stats/intake?days=${days}`),

  detect: (file, hint = '') => {
    const fd = new FormData()
    fd.append('file', file)
    if (hint) fd.append('hint', hint)
    return request('/detect', { method: 'POST', body: fd })
  },
  detectManual: (payload) => request('/detect/manual', { method: 'POST', body: payload }),
  detectHistory: (limit = 24) => request(`/detect/history?limit=${limit}`),
  detectDetail: (id) => request(`/detect/${id}`),
  deleteDetection: (id) => request(`/detect/${id}`, { method: 'DELETE' }),

  inventory: (status = 'active') => request(`/inventory?status=${status}`),
  priority: (limit = 5) => request(`/inventory/priority?limit=${limit}`),
  addInventory: (payload) => request('/inventory', { method: 'POST', body: payload }),
  updateInventory: (id, payload) => request(`/inventory/${id}`, { method: 'PATCH', body: payload }),
  consume: (id, payload = {}) => request(`/inventory/${id}/consume`, { method: 'POST', body: payload }),
  wasteItem: (id, payload) => request(`/inventory/${id}/waste`, { method: 'POST', body: payload }),
  removeInventory: (id) => request(`/inventory/${id}`, { method: 'DELETE' }),

  addMeal: (payload) => request('/meals', { method: 'POST', body: payload }),
  meals: (days = 14) => request(`/meals?days=${days}`),
}
