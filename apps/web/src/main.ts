import { createPinia } from 'pinia'
import { createApp } from 'vue'
import App from './App.vue'
import { parseOAuthCallback } from './engine/cloud/oauth'
import { getLocale, i18n, setLocale } from './i18n'
import router from './router'
import { installSeoMeta } from './seo/meta'
import { useCloudStore } from './stores/cloud'
import './polyfills'
import './styles/main.css'

const pinia = createPinia()
const app = createApp(App)
// До app.use(router): иначе можно пропустить начальный afterEach.
installSeoMeta(router)
app.use(pinia)
app.use(i18n)
app.use(router)
setLocale(getLocale())
app.mount('#app')

// OAuth2 callback: the backend redirects to /settings#oauth-token=... (or
// #oauth-error=...). Read the fragment once the router has settled (its
// initial navigation may restore the original URL) and strip it afterwards.
const oauthCallback = parseOAuthCallback(window.location.hash)
void router.isReady().then(() => {
  if (!oauthCallback)
    return
  window.history.replaceState(
    null,
    '',
    window.location.pathname + window.location.search,
  )
  const cloud = useCloudStore(pinia)
  if (oauthCallback.token)
    void cloud.completeOAuth(oauthCallback.token)
  else if (oauthCallback.error)
    cloud.failOAuth(oauthCallback.error)
})

// Register service worker for PWA
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {
    // SW registration failed - app works offline anyway via cache
  })
}
