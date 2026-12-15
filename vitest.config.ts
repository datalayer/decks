import { defineConfig } from 'vitest/config';
import { resolve } from 'node:path';

export default defineConfig({
  test: { environment: 'jsdom', include: ['src/**/__tests__/**/*.test.ts?(x)'] },
  resolve: {
    alias: {
      // Core's session components, from its source as the reactor is: the
      // Datalayer editor mounts them, and a test must not wait for core's build.
      '@datalayer/core/lib/components/session': resolve(__dirname, '../core/src/components/session/index.ts'),
      '@datalayer/reactor/react': resolve(__dirname, '../reactor/src/react/index.ts'),
      '@datalayer/reactor': resolve(__dirname, '../reactor/src/index.ts'),
    },
  },
});
