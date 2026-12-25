<script setup lang="ts">
import type { CurrencyCode } from '@/engine/pricing/currency'
import type { AppLocale } from '@/i18n'
import { computed, onMounted, ref, watch } from 'vue'
import { CURRENCIES } from '@/engine/pricing/currency'
import { getLocale, i18n, setLocale, SUPPORTED_LOCALES, t } from '@/i18n'
import { useCloudStore } from '@/stores/cloud'
import { useCommunityStore } from '@/stores/community'
import { useProjectStore } from '@/stores/project'
import { useUIStore } from '@/stores/ui'

const uiStore = useUIStore()
const projectStore = useProjectStore()
const cloudStore = useCloudStore()
const communityStore = useCommunityStore()

const locale = computed(() => i18n.global.locale.value as AppLocale)

const publishDescription = ref('')
const copiedShare = ref(false)

async function loadVisibility() {
  const id = projectStore.project.cloudId
  if (!id || !cloudStore.isAuthenticated)
    return
  const vis = await communityStore.loadVisibility(id)
  if (vis)
    publishDescription.value = vis.description
}

async function createShareLink() {
  const id = projectStore.project.cloudId
  if (!id) {
    uiStore.addToast('warning', t('settings.needCloud'))
    return
  }
  const token = await communityStore.createShareLink(id)
  if (token) {
    uiStore.addToast('success', t('settings.shareCreated'))
    void loadVisibility()
  } else {
    uiStore.addToast('error', communityStore.error ?? t('settings.shareCreateFailed'))
  }
}

async function revokeShareLink() {
  const id = projectStore.project.cloudId
  if (!id)
    return
  if (await communityStore.revokeShareLink(id)) {
    uiStore.addToast('success', t('settings.shareRevoked'))
  } else {
    uiStore.addToast('error', communityStore.error ?? t('settings.shareRevokeFailed'))
  }
}

async function copyShareLink() {
  const token = communityStore.visibility?.share_token
  if (!token)
    return
  const url = communityStore.shareUrl(token)
  try {
    await navigator.clipboard.writeText(url)
    copiedShare.value = true
    uiStore.addToast('success', t('settings.linkCopied'))
    setTimeout(() => (copiedShare.value = false), 2000)
  } catch {
    uiStore.addToast('info', url)
  }
}

async function togglePublish(published: boolean) {
  const id = projectStore.project.cloudId
  if (!id) {
    uiStore.addToast('warning', t('settings.needCloud'))
    return
  }
  const ok = await communityStore.setPublished(
    id,
    published,
    publishDescription.value.trim() || undefined,
  )
  uiStore.addToast(
    ok ? 'success' : 'error',
    ok
      ? (published ? t('settings.published') : t('settings.unpublished'))
      : (communityStore.error ?? t('settings.visibilityFailed')),
  )
}

// BYN is the base currency; alternatives follow in the catalog order (RUB first).
const alternativeCurrencies = CURRENCIES.filter(c => c.code !== 'BYN')

const cloudEmail = ref('')
const cloudPassword = ref('')
const apiBaseInput = ref(cloudStore.apiBase)
const verifyCode = ref('')
const resetCode = ref('')
const resetPasswordInput = ref('')
const forgotMode = ref(false)

function onCurrencyChange(e: Event) {
  projectStore.setProjectCurrency(
    (e.target as HTMLSelectElement).value as CurrencyCode,
  )
}

function onRateChange(code: CurrencyCode, e: Event) {
  const value = Number.parseFloat((e.target as HTMLInputElement).value)
  projectStore.setExchangeRate(code, value)
}

function onServiceRateChange(
  service: 'cutting' | 'edgeBanding' | 'boring',
  e: Event,
) {
  const value = Number.parseFloat((e.target as HTMLInputElement).value)
  projectStore.setServiceRate(service, value)
}

function applyApiBase() {
  cloudStore.setApiBase(apiBaseInput.value)
  apiBaseInput.value = cloudStore.apiBase
}

async function login() {
  if (await cloudStore.login(cloudEmail.value, cloudPassword.value))
    cloudPassword.value = ''
}

async function register() {
  if (await cloudStore.register(cloudEmail.value, cloudPassword.value))
    cloudPassword.value = ''
}

async function verify() {
  if (await cloudStore.verifyEmail(verifyCode.value.trim()))
    verifyCode.value = ''
}

async function resend() {
  await cloudStore.resendCode()
}

function cancelVerification() {
  verifyCode.value = ''
  cloudStore.cancelVerification()
}

function openForgot() {
  forgotMode.value = true
  cloudStore.clearMessages()
}

function closeForgot() {
  forgotMode.value = false
  cloudStore.clearMessages()
}

async function forgot() {
  if (await cloudStore.forgotPassword(cloudEmail.value)) {
    forgotMode.value = false
    resetCode.value = ''
    resetPasswordInput.value = ''
  }
}

async function resetPassword() {
  if (
    await cloudStore.resetPassword(
      resetCode.value.trim(),
      resetPasswordInput.value,
    )
  ) {
    resetCode.value = ''
    resetPasswordInput.value = ''
  }
}

function cancelReset() {
  resetCode.value = ''
  resetPasswordInput.value = ''
  cloudStore.cancelReset()
}

function oauthGoogle() {
  window.location.assign(cloudStore.googleAuthUrl())
}

watch(
  () => [cloudStore.isAuthenticated, projectStore.project.cloudId] as const,
  ([authed, cloudId]) => {
    if (authed && cloudId)
      void loadVisibility()
  },
)

function deleteCloudProject(id: string, name: string) {
  // eslint-disable-next-line no-alert -- нативный confirm, как в AppHeader
  if (confirm(t('settings.confirmDelete', { name })))
    void cloudStore.deleteCloudProject(id)
}

function formatCloudDate(iso: string) {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(getLocale() === 'ru' ? 'ru-RU' : 'en-US')
}

onMounted(() => {
  if (cloudStore.isAuthenticated && projectStore.project.cloudId)
    void loadVisibility()
  if (cloudStore.isAuthenticated)
    void cloudStore.refreshSession()
  void cloudStore.loadProviders()
})
</script>

<template>
  <div class="p-6">
    <h2 class="text-xl font-bold mb-4">
      {{ t('settings.title') }}
    </h2>
    <div class="panel">
      <div class="form-group">
        <label class="form-label">{{ t('settings.theme') }}</label>
        <select
          class="form-input"
          :value="uiStore.theme"
          @change="
            (e) =>
              uiStore.setTheme(
                (e.target as HTMLSelectElement).value as 'light' | 'dark',
              )
          "
        >
          <option value="light">
            {{ t('settings.light') }}
          </option>
          <option value="dark">
            {{ t('settings.dark') }}
          </option>
        </select>
      </div>
      <div class="form-group">
        <label class="form-label">{{ t('settings.language') }}</label>
        <select
          class="form-input"
          data-testid="settings-locale"
          :value="locale"
          @change="setLocale(($event.target as HTMLSelectElement).value as AppLocale)"
        >
          <option v-for="item in SUPPORTED_LOCALES" :key="item.code" :value="item.code">
            {{ item.label }}
          </option>
        </select>
      </div>
      <div class="form-group">
        <label class="form-label">{{ t('settings.currency') }}</label>
        <select
          class="form-input"
          :value="projectStore.project.currency"
          @change="onCurrencyChange"
        >
          <option v-for="cur in CURRENCIES" :key="cur.code" :value="cur.code">
            {{ cur.code }} — {{ cur.name }}
          </option>
        </select>
        <p class="text-xs text-muted">
          {{ t('settings.currencyHint') }}
        </p>
      </div>
      <div class="form-group">
        <label class="form-label">{{ t('settings.rates') }}</label>
        <div class="rates-grid">
          <div
            v-for="cur in alternativeCurrencies"
            :key="cur.code"
            class="rate-row"
          >
            <label class="text-sm">1 BYN = {{ cur.code }}</label>
            <input
              class="form-input rate-input"
              type="number"
              min="0.0001"
              step="any"
              :value="projectStore.project.exchangeRates[cur.code]"
              @change="(e) => onRateChange(cur.code, e)"
            >
          </div>
        </div>
      </div>
      <div class="form-group">
        <label class="form-label">{{ t('settings.serviceRates') }}</label>
        <div class="rates-grid">
          <div class="rate-row">
            <label class="text-sm">{{ t('settings.cuttingRate') }}</label>
            <input
              class="form-input rate-input"
              type="number"
              min="0"
              step="0.01"
              data-testid="rate-cutting"
              :value="projectStore.project.settings.serviceRates.cutting"
              @change="(e) => onServiceRateChange('cutting', e)"
            >
          </div>
          <div class="rate-row">
            <label class="text-sm">{{ t('settings.edgeRate') }}</label>
            <input
              class="form-input rate-input"
              type="number"
              min="0"
              step="0.01"
              data-testid="rate-edge"
              :value="projectStore.project.settings.serviceRates.edgeBanding"
              @change="(e) => onServiceRateChange('edgeBanding', e)"
            >
          </div>
          <div class="rate-row">
            <label class="text-sm">{{ t('settings.boringRate') }}</label>
            <input
              class="form-input rate-input"
              type="number"
              min="0"
              step="0.01"
              data-testid="rate-boring"
              :value="projectStore.project.settings.serviceRates.boring"
              @change="(e) => onServiceRateChange('boring', e)"
            >
          </div>
        </div>
        <p class="text-xs text-muted">
          {{ t('settings.serviceRatesHint') }}
        </p>
      </div>
    </div>

    <div class="panel cloud-panel">
      <h3 class="text-base font-semibold mb-2">
        {{ t('settings.cloud') }}
      </h3>
      <div class="form-group">
        <label class="form-label">{{ t('settings.apiBase') }}</label>
        <div class="cloud-row">
          <input
            v-model="apiBaseInput"
            class="form-input"
            placeholder="/api"
            :disabled="cloudStore.busy"
          >
          <button
            class="btn btn-secondary btn-sm"
            :disabled="cloudStore.busy"
            @click="applyApiBase"
          >
            {{ t('settings.apply') }}
          </button>
        </div>
        <p class="text-xs text-muted">
          {{ t('settings.apiHint') }}
        </p>
      </div>

      <template v-if="!cloudStore.isAuthenticated">
        <!-- Verification code from the registration email -->
        <template v-if="cloudStore.pendingEmail">
          <p class="text-sm mb-2" data-testid="verify-hint">
            {{ t('settings.verifySent') }}
            <strong>{{ cloudStore.pendingEmail }}</strong>{{ t('settings.verifySentTail') }}
          </p>
          <div class="form-group">
            <label class="form-label">{{ t('settings.verifyCode') }}</label>
            <input
              v-model="verifyCode"
              class="form-input"
              data-testid="verify-code-input"
              inputmode="numeric"
              maxlength="6"
              autocomplete="one-time-code"
              placeholder="123456"
              @keyup.enter="verify"
            >
            <p
              v-if="cloudStore.devCode"
              class="text-xs text-muted"
              data-testid="dev-code"
            >
              {{ t('settings.devCode', { code: cloudStore.devCode }) }}
            </p>
          </div>
          <div class="cloud-actions">
            <button
              class="btn btn-primary btn-sm"
              data-testid="verify-submit"
              :disabled="cloudStore.busy || verifyCode.trim().length < 6"
              @click="verify"
            >
              {{ t('settings.confirm') }}
            </button>
            <button
              class="btn btn-secondary btn-sm"
              data-testid="resend-code"
              :disabled="cloudStore.busy"
              @click="resend"
            >
              {{ t('settings.resend') }}
            </button>
            <button
              class="btn btn-ghost btn-sm"
              data-testid="verify-cancel"
              :disabled="cloudStore.busy"
              @click="cancelVerification"
            >
              {{ t('common.cancel') }}
            </button>
          </div>
        </template>

        <!-- Password reset: code from the email + new password -->
        <template v-else-if="cloudStore.resetEmail">
          <p class="text-sm mb-2" data-testid="reset-hint">
            {{ t('settings.resetSent') }} <strong>{{ cloudStore.resetEmail }}</strong> {{ t('settings.resetSentTail') }}
          </p>
          <div class="form-group">
            <label class="form-label">{{ t('settings.resetCode') }}</label>
            <input
              v-model="resetCode"
              class="form-input"
              data-testid="reset-code-input"
              inputmode="numeric"
              maxlength="6"
              autocomplete="one-time-code"
              placeholder="123456"
            >
            <p
              v-if="cloudStore.devCode"
              class="text-xs text-muted"
              data-testid="dev-code"
            >
              {{ t('settings.devCode', { code: cloudStore.devCode }) }}
            </p>
          </div>
          <div class="form-group">
            <label class="form-label">{{ t('settings.newPassword') }}</label>
            <input
              v-model="resetPasswordInput"
              class="form-input"
              data-testid="reset-password-input"
              type="password"
              autocomplete="new-password"
              :placeholder="t('settings.passwordPlaceholder')"
            >
          </div>
          <div class="cloud-actions">
            <button
              class="btn btn-primary btn-sm"
              data-testid="reset-submit"
              :disabled="
                cloudStore.busy
                  || resetCode.trim().length < 6
                  || resetPasswordInput.length < 8
              "
              @click="resetPassword"
            >
              {{ t('settings.changePassword') }}
            </button>
            <button
              class="btn btn-ghost btn-sm"
              data-testid="reset-cancel"
              :disabled="cloudStore.busy"
              @click="cancelReset"
            >
              {{ t('common.cancel') }}
            </button>
          </div>
        </template>

        <!-- Request a password reset code -->
        <template v-else-if="forgotMode">
          <div class="form-group">
            <label class="form-label">Email</label>
            <input
              v-model="cloudEmail"
              class="form-input"
              data-testid="cloud-email"
              type="email"
              autocomplete="username"
              placeholder="you@example.com"
            >
            <p class="text-xs text-muted">
              {{ t('settings.forgotHint') }}
            </p>
          </div>
          <div class="cloud-actions">
            <button
              class="btn btn-primary btn-sm"
              data-testid="forgot-submit"
              :disabled="cloudStore.busy || !cloudEmail"
              @click="forgot"
            >
              {{ t('settings.sendReset') }}
            </button>
            <button
              class="btn btn-ghost btn-sm"
              data-testid="forgot-back"
              :disabled="cloudStore.busy"
              @click="closeForgot"
            >
              {{ t('settings.back') }}
            </button>
          </div>
        </template>

        <!-- Email + password sign-in / registration -->
        <template v-else>
          <div class="form-group">
            <label class="form-label">Email</label>
            <input
              v-model="cloudEmail"
              class="form-input"
              data-testid="cloud-email"
              type="email"
              autocomplete="username"
              placeholder="you@example.com"
            >
          </div>
          <div class="form-group">
            <label class="form-label">{{ t('settings.password') }}</label>
            <input
              v-model="cloudPassword"
              class="form-input"
              data-testid="cloud-password"
              type="password"
              autocomplete="current-password"
              :placeholder="t('settings.passwordPlaceholder')"
            >
          </div>
          <div class="cloud-actions">
            <button
              class="btn btn-primary btn-sm"
              data-testid="cloud-login"
              :disabled="cloudStore.busy || !cloudEmail || !cloudPassword"
              @click="login"
            >
              {{ t('settings.signIn') }}
            </button>
            <button
              class="btn btn-secondary btn-sm"
              data-testid="cloud-register"
              :disabled="cloudStore.busy || !cloudEmail || !cloudPassword"
              @click="register"
            >
              {{ t('settings.signUp') }}
            </button>
            <button
              class="btn btn-ghost btn-sm"
              data-testid="forgot-link"
              :disabled="cloudStore.busy"
              @click="openForgot"
            >
              {{ t('settings.forgot') }}
            </button>
          </div>
          <template v-if="cloudStore.providers.google">
            <div class="cloud-divider">
              <span>{{ t('settings.or') }}</span>
            </div>
            <button
              class="btn btn-secondary btn-sm"
              data-testid="oauth-google"
              :disabled="cloudStore.busy"
              @click="oauthGoogle"
            >
              {{ t('settings.google') }}
            </button>
          </template>
        </template>
      </template>

      <template v-else>
        <div class="cloud-account">
          <span class="text-sm">
            {{ t('settings.signedInAs') }} <strong>{{ cloudStore.user?.email }}</strong>
          </span>
          <button
            class="btn btn-ghost btn-sm"
            data-testid="cloud-logout"
            :disabled="cloudStore.busy"
            @click="cloudStore.logout()"
          >
            {{ t('settings.logout') }}
          </button>
        </div>
        <div class="cloud-actions">
          <button
            class="btn btn-primary btn-sm"
            :disabled="cloudStore.busy"
            @click="cloudStore.saveCurrentProject()"
          >
            {{ t('settings.saveCloud') }}
          </button>
          <button
            class="btn btn-secondary btn-sm"
            :disabled="cloudStore.busy"
            @click="cloudStore.fetchProjects()"
          >
            {{ t('settings.refreshList') }}
          </button>
        </div>
        <div v-if="cloudStore.projects.length" class="cloud-projects">
          <div
            v-for="p in cloudStore.projects"
            :key="p.id"
            class="cloud-project"
          >
            <div class="cloud-project-info">
              <span class="text-sm">{{ p.name }}</span>
              <span class="text-xs text-muted">{{
                formatCloudDate(p.updated_at)
              }}</span>
            </div>
            <div class="cloud-project-actions">
              <button
                class="btn btn-secondary btn-sm"
                :disabled="cloudStore.busy"
                @click="cloudStore.loadCloudProject(p.id)"
              >
                {{ t('settings.load') }}
              </button>
              <button
                class="btn btn-danger btn-sm"
                :disabled="cloudStore.busy"
                @click="deleteCloudProject(p.id, p.name)"
              >
                {{ t('common.delete') }}
              </button>
            </div>
          </div>
        </div>
        <p v-else class="text-xs text-muted">
          {{ t('settings.noCloudProjects') }}
        </p>
      </template>

      <p v-if="cloudStore.error" class="cloud-error text-sm">
        {{ cloudStore.error }}
      </p>
      <p v-if="cloudStore.status" class="cloud-status text-sm">
        {{ cloudStore.status }}
      </p>
    </div>

    <div v-if="cloudStore.isAuthenticated" class="panel cloud-panel" data-testid="community-panel">
      <h3 class="text-base font-semibold mb-2">
        {{ t('settings.community') }}
      </h3>
      <p v-if="!projectStore.project.cloudId" class="text-sm text-muted">
        {{ t('settings.communitySaveHint') }}
      </p>
      <template v-else>
        <p class="text-sm mb-2">
          {{ t('settings.projectLabel') }} <strong>{{ projectStore.project.name }}</strong>
        </p>
        <div class="cloud-actions">
          <button
            v-if="!communityStore.visibility?.share_token"
            class="btn btn-secondary btn-sm"
            data-testid="community-create-share"
            :disabled="communityStore.busy"
            @click="createShareLink"
          >
            {{ t('settings.createShare') }}
          </button>
          <template v-else>
            <button
              class="btn btn-primary btn-sm"
              data-testid="community-copy-share"
              @click="copyShareLink"
            >
              {{ copiedShare ? t('settings.copied') : t('settings.copyLink') }}
            </button>
            <button
              class="btn btn-ghost btn-sm"
              data-testid="community-revoke-share"
              :disabled="communityStore.busy"
              @click="revokeShareLink"
            >
              {{ t('settings.revokeShare') }}
            </button>
          </template>
          <button
            class="btn btn-secondary btn-sm"
            data-testid="community-load-visibility"
            :disabled="communityStore.busy"
            @click="loadVisibility"
          >
            {{ t('settings.refreshStatus') }}
          </button>
        </div>
        <p
          v-if="communityStore.visibility?.share_token"
          class="text-xs text-muted share-url"
          data-testid="community-share-url"
        >
          {{ communityStore.shareUrl(communityStore.visibility.share_token) }}
        </p>
        <div class="form-group mt-4">
          <label class="form-label">{{ t('settings.description') }}</label>
          <textarea
            v-model="publishDescription"
            class="form-input"
            data-testid="community-description"
            rows="2"
            maxlength="2000"
            :placeholder="t('settings.descriptionPlaceholder')"
          />
        </div>
        <div class="cloud-actions">
          <button
            v-if="!communityStore.visibility?.is_public"
            class="btn btn-primary btn-sm"
            data-testid="community-publish"
            :disabled="communityStore.busy"
            @click="togglePublish(true)"
          >
            {{ t('settings.publish') }}
          </button>
          <button
            v-else
            class="btn btn-danger btn-sm"
            data-testid="community-unpublish"
            :disabled="communityStore.busy"
            @click="togglePublish(false)"
          >
            {{ t('settings.unpublish') }}
          </button>
        </div>
        <p v-if="communityStore.visibility?.is_public" class="text-xs text-muted">
          {{ t('settings.visibleInGallery') }}
        </p>
      </template>
      <p v-if="communityStore.error" class="cloud-error text-sm">
        {{ communityStore.error }}
      </p>
    </div>
  </div>
</template>

<style scoped>
.rates-grid {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-width: 320px;
}
.rate-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.rate-input {
  width: 120px;
}
.cloud-panel {
  margin-top: 16px;
  max-width: 560px;
}
.share-url {
  margin-top: 8px;
  word-break: break-all;
}
.cloud-row {
  display: flex;
  gap: 8px;
}
.cloud-row .form-input {
  flex: 1;
}
.cloud-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 12px;
}
.cloud-divider {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 4px 0 8px;
  color: var(--color-text-muted);
  font-size: 12px;
}
.cloud-divider::before,
.cloud-divider::after {
  content: '';
  flex: 1;
  height: 1px;
  background: var(--color-border);
}
.cloud-account {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 12px;
}
.cloud-projects {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.cloud-project {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
}
.cloud-project-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.cloud-project-actions {
  display: flex;
  flex-shrink: 0;
  gap: 6px;
}
.cloud-error {
  margin-top: 8px;
  color: var(--color-danger-text);
}
.cloud-status {
  margin-top: 8px;
  color: var(--color-success-text);
}
</style>
