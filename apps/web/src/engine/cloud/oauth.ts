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
      return 'Вход через Google отменён'
    case 'invalid_state':
    case 'invalid_request':
      return 'Сессия входа через Google истекла — попробуйте снова'
    case 'email_not_verified':
    case 'email_missing':
    case 'invalid_email':
      return 'Google не подтвердил email этого аккаунта'
    case 'token_exchange_failed':
    case 'userinfo_failed':
      return 'Не удалось связаться с Google — попробуйте позже'
    default:
      return 'Не удалось войти через Google'
  }
}
