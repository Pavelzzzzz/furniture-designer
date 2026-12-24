<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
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

const PAGES: LandingPage[] = [
  {
    slug: 'kitchen',
    title: 'Онлайн-конструктор кухни',
    lead: 'Спроектируйте кухню с точностью до миллиметра: расстановка модулей, столешницы, техника, свет и фотореалистичный рендер прямо в браузере.',
    bullets: [
      'Готовые сценарии «Кухня по стене» и привязка модулей к стенам помещения',
      'Автоматический расчёт деталей, кромки, присадки и раскроя листа',
      'Смета по материалам, фурнитуре и услугам производства',
      'Панорама 360°, видеооблёт и презентация PDF для клиента',
    ],
    cta: 'Собрать кухню',
  },
  {
    slug: 'wardrobe',
    title: 'Проектирование шкафов и гардеробных',
    lead: 'Высота до потолка, наполнение полками и штангами, распашные и раздвижные двери — всё в едином проекте с точными чертежами.',
    bullets: [
      'Сценарий «Гардероб в нишу» с подгонкой под габариты комнаты',
      'Схемы присадки по системе 32 мм и чашки петель',
      'Размерные чертежи деталей в PDF',
      'Гостевой черновик: начните проект без регистрации',
    ],
    cta: 'Начать гардероб',
  },
  {
    slug: 'nesting',
    title: 'Раскрой и присадка деталей',
    lead: 'Автоматическая раскладка деталей на листах ЛДСП с учётом текстуры, кромки и отходов. Присадка выводится отдельными картами.',
    bullets: [
      'Оптимизация раскроя листов и расчёт расхода материала',
      'Карты присадки с диаметрами и координатами отверстий',
      'G-code для ЧПУ: GRBL, Mach3, LinuxCNC с симуляцией',
      'Экспорт CSV, DXF и GLB',
    ],
    cta: 'Открыть раскрой',
  },
  {
    slug: 'quote',
    title: 'Смета и коммерческое предложение',
    lead: 'Считайте стоимость корпуса, фасадов, фурнитуры и услуг в BYN, RUB, USD и EUR. Готовьте КП клиенту за пару кликов.',
    bullets: [
      'Живая смета с выбором поставщиков и валют',
      'Коммерческое предложение PDF с составом проекта',
      'Презентация проекта со снимками и планом помещения',
      'Публикация в галерее сообщества и ссылка-приглашение',
    ],
    cta: 'Рассчитать стоимость',
  },
]

const slug = computed(() => {
  const param = route.params.slug
  return typeof param === 'string' ? param : ''
})

const page = computed(() =>
  PAGES.find(p => p.slug === slug.value) ?? null,
)

const showNotFound = computed(() => slug.value !== '' && !page.value)
</script>

<template>
  <div class="landing" data-testid="landing-view">
    <header class="landing-hero">
      <div class="landing-logo">
        ▣ МебельКонструктор
      </div>
      <nav class="landing-nav">
        <router-link :to="{ name: 'editor' }">
          Конструктор
        </router-link>
        <router-link :to="{ name: 'community' }">
          Сообщество
        </router-link>
        <a href="#features">Возможности</a>
        <a href="#pages">Решения</a>
      </nav>
      <button
        class="btn btn-primary btn-sm"
        data-testid="landing-open-app"
        @click="uiStore.addToast('info', 'Откройте конструктор и начните проект')"
      >
        <router-link :to="{ name: 'editor' }" class="landing-cta-link">
          Открыть конструктор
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
        <h1>Страница не найдена</h1>
        <p class="landing-lead">
          Такого раздела нет. Выберите одно из решений ниже.
        </p>
        <router-link :to="{ name: 'landing' }" class="btn btn-secondary">
          На главную
        </router-link>
      </section>
    </template>

    <template v-else>
      <section class="landing-section landing-hero-main">
        <h1>Проектируйте мебель онлайн — от идеи до станка</h1>
        <p class="landing-lead">
          Планировка помещения, расстановка модулей, раскрой, присадка,
          смета, рендер и документация для клиента и производства в одном
          приложении.
        </p>
        <div class="landing-hero-actions">
          <router-link :to="{ name: 'editor' }" class="btn btn-primary" data-testid="landing-start">
            Начать проект бесплатно
          </router-link>
          <router-link :to="{ name: 'community' }" class="btn btn-secondary">
            Смотреть проекты сообщества
          </router-link>
        </div>
      </section>

      <section id="features" class="landing-section">
        <h2>Возможности</h2>
        <div class="landing-features">
          <div class="panel landing-feature">
            <div class="landing-feature-icon">
              ◧
            </div>
            <h3>3D-конструктор и помещение</h3>
            <p class="text-sm text-muted">
              Комната с окнами, дверями и светом, привязка модулей к стенам,
              режим «Полёт» и линейка.
            </p>
          </div>
          <div class="panel landing-feature">
            <div class="landing-feature-icon">
              ▤
            </div>
            <h3>Раскрой, присадка и ЧПУ</h3>
            <p class="text-sm text-muted">
              Оптимальный раскрой листов, карты присадки, размерные чертежи и
              G-code для GRBL, Mach3 и LinuxCNC.
            </p>
          </div>
          <div class="panel landing-feature">
            <div class="landing-feature-icon">
              ◈
            </div>
            <h3>Рендер и документация</h3>
            <p class="text-sm text-muted">
              Фотореализм со свечением и тон-маппингом, панорама 360°, видео,
              презентация и КП клиенту в PDF.
            </p>
          </div>
          <div class="panel landing-feature">
            <div class="landing-feature-icon">
              ☷
            </div>
            <h3>Смета и сообщество</h3>
            <p class="text-sm text-muted">
              Живая смета в разных валютах, гостевой черновик, публикация
              проектов и ссылки-приглашения.
            </p>
          </div>
        </div>
      </section>

      <section id="pages" class="landing-section">
        <h2>Решения</h2>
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
            <span class="landing-page-more">Подробнее →</span>
          </router-link>
        </div>
      </section>
    </template>

    <footer class="landing-footer text-xs text-muted">
      МебельКонструктор — проектирование корпусной мебели, раскрой и подготовка производства.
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
