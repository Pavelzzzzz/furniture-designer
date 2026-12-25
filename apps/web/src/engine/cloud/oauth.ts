import { t } from '@/i18n'

export interface OAuthCallbackResult {
  token?: string
  error?: string
}

/**
 * Parses the URL fragment the backend appends after an OAuth2 callback:
 * `#oauth-token=<jwt>` on success or `#oauth-error=<code>` on failure.
 */
export function parseOAuthCallback(hash: string): OAuthCallbackResult | null {
  if (!hash || hash === '#')
    return null
  const params = new URLSearchParams(hash.replace(/^#/, ''))
  const token = params.get('oauth-token')
  if (token)
    return { token }
  const error = params.get('oauth-error')
  if (error)
    return { error }
  return null
}

/** Maps a backend OAuth error code to a user-facing message. */
export function oauthErrorMessage(code: string): string {
  switch (code) {
    case 'access_denied':
      return t('stores.oauth.denied')
    case 'invalid_state':
    case 'invalid_request':
      return t('stores.oauth.expired')
    case 'email_not_verified':
    case 'email_missing':
    case 'invalid_email':
      return t('stores.oauth.emailUnverified')
    case 'token_exchange_failed':
    case 'userinfo_failed':
      return t('stores.oauth.googleUnreachable')
    default:
      return t('stores.oauth.failed')
  }
}
