export function formatDate(value, withYear = false) {
  if (!value) return '—'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return value
  const m = d.getMonth() + 1
  const day = d.getDate()
  return withYear ? `${d.getFullYear()} 年 ${m} 月 ${day} 日` : `${m} 月 ${day} 日`
}

export function weekdayCn(date = new Date()) {
  return ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][date.getDay()]
}

export function relativeDays(days) {
  if (days === null || days === undefined) return '—'
  if (days < 0) return `过期 ${Math.abs(days)} 天`
  if (days === 0) return '今天到期'
  if (days === 1) return '明天到期'
  return `还剩 ${days} 天`
}

export function money(value) {
  const n = Number(value || 0)
  return n.toFixed(n % 1 === 0 ? 0 : 1)
}

export function levelClass(level) {
  return { 新鲜: 'fresh', 半新鲜: 'half', 不新鲜: 'bad' }[level] || 'plain'
}

export function pct(value, total) {
  if (!total) return 0
  return Math.max(0, Math.min(100, (value / total) * 100))
}

export function greeting(date = new Date()) {
  const h = date.getHours()
  if (h < 5) return '夜深了'
  if (h < 11) return '早上好'
  if (h < 14) return '中午好'
  if (h < 18) return '下午好'
  return '晚上好'
}

export function debounce(fn, wait = 300) {
  let timer
  return (...args) => {
    clearTimeout(timer)
    timer = setTimeout(() => fn(...args), wait)
  }
}
