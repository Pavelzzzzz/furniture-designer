import antfu from '@antfu/eslint-config'

export default antfu(
  {
    typescript: true,
    vue: true,
    jsonc: true,
    yaml: true,
  },
  {
    rules: {
      // Project uses Russian UI strings; allow long lines in views/templates
      'max-len': 'off',
      'style/brace-style': ['error', '1tbs', { allowSingleLine: true }],
    },
  },
  {
    files: ['**/*.d.ts'],
    rules: { 'ts/consistent-type-definitions': 'off' },
  },
)
