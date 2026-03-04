import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    timeout: 10000,
    coverage: {
      provider: 'v8',
    },
  },
});
