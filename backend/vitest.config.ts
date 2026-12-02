import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    exclude: ['dist/**', 'node_modules/**'],
    pool: 'forks',
    env: { AUTH_MODE: 'disabled', DATABASE_URL: '' },
  },
})
