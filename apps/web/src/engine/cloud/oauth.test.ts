import { describe, expect, it } from 'vitest'
import { oauthErrorMessage, parseOAuthCallback } from './oauth'

describe('parseOAuthCallback', () => {
  it('extracts the token from the fragment', () => {
    expect(parseOAuthCallback('#oauth-token=abc.def.ghi')).toEqual({
      token: 'abc.def.ghi',
    })
  })

  it('extracts the error code from the fragment', () => {
    expect(parseOAuthCallback('#oauth-error=access_denied')).toEqual({
      error: 'access_denied',
    })
  })

  it('returns null for empty or unrelated hashes', () => {
    expect(parseOAuthCallback('')).toBeNull()
    expect(parseOAuthCallback('#')).toBeNull()
    expect(parseOAuthCallback('#section')).toBeNull()
  })
})

describe('oauthErrorMessage', () => {
  it('maps every backend error code to a Russian message', () => {
    expect(oauthErrorMessage('access_denied')).toContain('отменён')
    expect(oauthErrorMessage('invalid_state')).toContain('истекла')
    expect(oauthErrorMessage('email_not_verified')).toContain('email')
    expect(oauthErrorMessage('token_exchange_failed')).toContain('Google')
    expect(oauthErrorMessage('something_else')).toBe('Не удалось войти через Google')
  })
})
