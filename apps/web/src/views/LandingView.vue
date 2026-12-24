<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { t } from '@/i18n'
import { useUIStore } from '@/stores/ui'

const route = useRoute()
const uiStore = useUIStore()

interface LandingPage {
  slug: string
  title: string
  lead: string
  bullets: string[]
  cta: string
}

const PAGES = computed<LandingPage[]>(() => [
  {
    slug: 'kitchen',
    title: t('landing.pages.kitchen.title'),
    lead: t('landing.pages.kitchen.lead'),
    bullets: [
      t('landing.pages.kitchen.b1'),
      t('landing.pages.kitchen.b2'),
      t('landing.pages.kitchen.b3'),
      t('landing.pages.kitchen.b4'),
    ],
    cta: t('landing.pages.kitchen.cta'),
  },
  {
    slug: 'wardrobe',
    title: t('landing.pages.wardrobe.title'),
    lead: t('landing.pages.wardrobe.lead'),
    bullets: [
      t('landing.pages.wardrobe.b1'),
      t('landing.pages.wardrobe.b2'),
      t('landing.pages.wardrobe.b3'),
      t('landing.pages.wardrobe.b4'),
    ],
    cta: t('landing.pages.wardrobe.cta'),
  },
  {
    slug: 'nesting',
    title: t('landing.pages.nesting.title'),
    lead: t('landing.pages.nesting.lead'),
    bullets: [
      t('landing.pages.nesting.b1'),
      t('landing.pages.nesting.b2'),
      t('landing.pages.nesting.b3'),
      t('landing.pages.nesting.b4'),
    ],
    cta: t('landing.pages.nesting.cta'),
  },
  {
    slug: 'quote',
    title: t('landing.pages.quote.title'),
    lead: t('landing.pages.quote.lead'),
    bullets: [
      t('landing.pages.quote.b1'),
      t('landing.pages.quote.b2'),
      t('landing.pages.quote.b3'),
      t('landing.pages.quote.b4'),
    ],
    cta: t('landing.pages.quote.cta'),
  },
])

const slug = computed(() => {
  const param = route.params.slug
  return typeof param === 'string' ? param : ''
})

const page = computed(() =>
  PAGES.value.find(p => p.slug === slug.value) ?? null,
)

const showNotFound = computed(() => slug.value !== '' && !page.value)
</script>

<template>
  <div class="landing" data-testid="landing-view">
    <header class="landing-hero">
      <div class="landing-logo">
        ▣ {{ t('landing.brand') }}
      </div>
      <nav class="landing-nav">
        <router-link :to="{ name: 'editor' }">
          {{ t('landing.navConstructor') }}
        </router-link>
        <router-link :to="{ name: 'community' }">
          {{ t('landing.navCommunity') }}
        </router-link>
        <a href="#features">{{ t('landing.navFeatures') }}</a>
        <a href="#pages">{{ t('landing.navSolutions') }}</a>
      </nav>
      <button
        class="btn btn-primary btn-sm"
        data-testid="landing-open-app"
        @click="uiStore.addToast('info', t('landing.toastOpen'))"
      >
        <router-link :to="{ name: 'editor' }" class="landing-cta-link">
          {{ t('landing.openApp') }}
        </router-link>
      </button>
    </header>

    <template v-if="page">
      <section class="landing-section landing-page-hero" data-testid="landing-page">
        <h1>{{ page.title }}</h1>
        <p class="landing-lead">
          {{ page.lead }}
        </p>
        <ul class="landing-bullets">
          <li v-for="b in page.bullets" :key="b">
            {{ b }}
          </li>
        </ul>
        <router-link :to="{ name: 'editor' }" class="btn btn-primary">
          {{ page.cta }}
        </router-link>
      </section>
    </template>

    <template v-else-if="showNotFound">
      <section class="landing-section landing-page-hero" data-testid="landing-not-found">
        <h1>{{ t('landing.notFoundTitle') }}</h1>
        <p class="landing-lead">
          {{ t('landing.notFoundText') }}
        </p>
        <router-link :to="{ name: 'landing' }" class="btn btn-secondary">
          {{ t('landing.toHome') }}
        </router-link>
      </section>
    </template>

    <template v-else>
      <section class="landing-section landing-hero-main">
        <h1>{{ t('landing.heroTitle') }}</h1>
        <p class="landing-lead">
          {{ t('landing.heroLead') }}
        </p>
        <div class="landing-hero-actions">
          <router-link :to="{ name: 'editor' }" class="btn btn-primary" data-testid="landing-start">
            {{ t('landing.startFree') }}
          </router-link>
          <router-link :to="{ name: 'community' }" class="btn btn-secondary">
            {{ t('landing.seeCommunity') }}
          </router-link>
        </div>
      </section>

      <section id="features" class="landing-section">
        <h2>{{ t('landing.featuresTitle') }}</h2>
        <div class="landing-features">
          <div class="panel landing-feature">
            <div class="landing-feature-icon">
              ◧
            </div>
            <h3>{{ t('landing.features.f1title') }}</h3>
            <p class="text-sm text-muted">
              {{ t('landing.features.f1text') }}
            </p>
          </div>
          <div class="panel landing-feature">
            <div class="landing-feature-icon">
              ▤
            </div>
            <h3>{{ t('landing.features.f2title') }}</h3>
            <p class="text-sm text-muted">
              {{ t('landing.features.f2text') }}
            </p>
          </div>
          <div class="panel landing-feature">
            <div class="landing-feature-icon">
              ◈
            </div>
            <h3>{{ t('landing.features.f3title') }}</h3>
            <p class="text-sm text-muted">
              {{ t('landing.features.f3text') }}
            </p>
          </div>
          <div class="panel landing-feature">
            <div class="landing-feature-icon">
              ☷
            </div>
            <h3>{{ t('landing.features.f4title') }}</h3>
            <p class="text-sm text-muted">
              {{ t('landing.features.f4text') }}
            </p>
          </div>
        </div>
      </section>

      <section id="pages" class="landing-section">
        <h2>{{ t('landing.solutionsTitle') }}</h2>
        <div class="landing-pages">
          <router-link
            v-for="p in PAGES"
            :key="p.slug"
            :to="{ name: 'landing-page', params: { slug: p.slug } }"
            class="panel landing-page-card"
            :data-testid="`landing-link-${p.slug}`"
          >
            <h3>{{ p.title }}</h3>
            <p class="text-sm text-muted">
              {{ p.lead }}
            </p>
            <span class="landing-page-more">{{ t('landing.more') }}</span>
          </router-link>
        </div>
      </section>
    </template>

    <footer class="landing-footer text-xs text-muted">
      {{ t('landing.footer') }}
    </footer>
  </div>
</template>

<style scoped>
.landing {
  height: 100%;
  overflow-y: auto;
  background: var(--color-bg);
  color: var(--color-text);
}
.landing-hero {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 12px 24px;
  border-bottom: 1px solid var(--color-border);
  background: var(--color-bg-elevated);
  flex-wrap: wrap;
}
.landing-logo {
  font-weight: 700;
  font-size: 16px;
  color: var(--color-primary-text);
}
.landing-nav {
  display: flex;
  gap: 16px;
  flex: 1;
  flex-wrap: wrap;
  font-size: 13px;
}
.landing-nav a {
  color: var(--color-text-muted);
  text-decoration: none;
}
.landing-nav a:hover {
  color: var(--color-text);
}
.landing-cta-link {
  color: inherit;
  text-decoration: none;
}
.landing-section {
  max-width: 1040px;
  margin: 0 auto;
  padding: 40px 24px 0;
}
.landing-page-hero {
  padding-top: 56px;
}
.landing-section h1 {
  font-size: 32px;
  line-height: 1.2;
  font-weight: 800;
  margin-bottom: 12px;
}
.landing-section h2 {
  font-size: 22px;
  font-weight: 700;
  margin-bottom: 16px;
}
.landing-lead {
  font-size: 16px;
  line-height: 1.55;
  color: var(--color-text-muted);
  max-width: 720px;
  margin-bottom: 20px;
}
.landing-hero-actions {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
}
.landing-bullets {
  margin: 0 0 24px;
  padding-left: 20px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  color: var(--color-text);
  font-size: 14px;
}
.landing-features {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: 16px;
}
.landing-feature-icon {
  font-size: 22px;
  color: var(--color-primary-text);
  margin-bottom: 8px;
}
.landing-feature h3 {
  font-size: 14px;
  font-weight: 600;
  margin-bottom: 6px;
}
.landing-pages {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
  gap: 16px;
}
.landing-page-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  text-decoration: none;
  color: inherit;
  transition: border-color var(--transition-fast);
}
.landing-page-card:hover {
  border-color: var(--color-primary);
  text-decoration: none;
}
.landing-page-card h3 {
  font-size: 15px;
  font-weight: 600;
}
.landing-page-more {
  margin-top: auto;
  font-size: 13px;
  color: var(--color-primary-text);
}
.landing-footer {
  max-width: 1040px;
  margin: 0 auto;
  padding: 40px 24px 24px;
}
</style>
