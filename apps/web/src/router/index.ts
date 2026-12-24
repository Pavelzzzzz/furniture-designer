import { createRouter, createWebHistory } from 'vue-router'

const routes = [
  { path: '/', name: 'editor', component: () => import('@/views/EditorView.vue') },
  { path: '/nesting', name: 'nesting', component: () => import('@/views/NestingView.vue') },
  { path: '/hardware', name: 'hardware', component: () => import('@/views/HardwareView.vue') },
  { path: '/export', name: 'export', component: () => import('@/views/ExportView.vue') },
  { path: '/settings', name: 'settings', component: () => import('@/views/SettingsView.vue') },
  { path: '/community', name: 'community', component: () => import('@/views/CommunityView.vue') },
  { path: '/welcome', name: 'landing', component: () => import('@/views/LandingView.vue') },
  { path: '/welcome/:slug', name: 'landing-page', component: () => import('@/views/LandingView.vue') },
  { path: '/admin', name: 'admin', component: () => import('@/views/AdminView.vue') },
]

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes,
})

export default router
