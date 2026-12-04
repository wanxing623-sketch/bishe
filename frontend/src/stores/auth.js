import { defineStore } from 'pinia'
import { api, clearSession, getToken, getUser, setSession } from '../lib/api'

export const useAuthStore = defineStore('auth', {
  state: () => ({
    token: getToken(),
    user: getUser(),
    ready: false,
  }),
  getters: {
    loggedIn: (s) => Boolean(s.token),
    displayName: (s) => s.user?.nickname || s.user?.username || '你',
    initial: (s) => (s.user?.nickname || s.user?.username || '知').slice(0, 1),
  },
  actions: {
    async login(username, password) {
      const data = await api.login(username, password)
      this.token = data.access_token
      this.user = data.user
      setSession(data.access_token, data.user)
    },
    async register(payload) {
      const data = await api.register(payload)
      this.token = data.access_token
      this.user = data.user
      setSession(data.access_token, data.user)
    },
    async verify() {
      if (!this.token) {
        this.ready = true
        return false
      }
      try {
        this.user = await api.me()
        return true
      } catch {
        this.logout()
        return false
      } finally {
        this.ready = true
      }
    },
    logout() {
      clearSession()
      this.token = ''
      this.user = {}
    },
  },
})
