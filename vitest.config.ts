import { defineConfig } from 'vitest/config';

// The logic core is plain TypeScript, so tests run in Node with no DOM and no
// React Native shims. If a test in here ever needs a browser environment, that
// is a signal something UI-shaped leaked into /core.
//
// Imports across the four directories are relative on purpose. Path aliases
// would have to be kept in sync across Metro, Vitest, tsx and tsc, and that is
// four places for the build to break for no benefit at this depth.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['core/**/*.test.ts', 'sim/**/*.test.ts', 'tests/**/*.test.ts'],
    exclude: ['node_modules/**', 'dist/**', '.expo/**'],
    reporters: ['default'],
  },
});
