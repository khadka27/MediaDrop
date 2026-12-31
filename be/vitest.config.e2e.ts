import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    env: {
      BULLMQ_PREFIX: `mediadrop-e2e-${process.pid}`,
    },
  },
});
