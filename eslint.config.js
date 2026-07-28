// Flat ESLint config.
//
// The rules in here are not style preferences. They are the architecture:
// /core and /sim must stay pure TypeScript that runs in Node, and they must
// stay deterministic. If one of these rules fires, the fix is to move code,
// not to add an eslint-disable.

const expoConfig = require('eslint-config-expo/flat');
const tseslint = require('typescript-eslint');

/** Modules that would drag a UI or platform runtime into the logic core. */
const UI_RUNTIME_IMPORTS = [
  'react',
  'react-dom',
  'react-native',
  'expo',
  'expo-router',
  'expo-sqlite',
  'expo-status-bar',
  'zustand',
];

/** Glob patterns for the same, plus any path that reaches into /app. */
const UI_RUNTIME_PATTERNS = [
  'react-native/*',
  'react-native-*',
  'expo-*',
  '@expo/*',
  'zustand/*',
];

const APP_PATTERNS = [
  '@app/*',
  '@app/**',
  'app/*',
  '**/app/*',
  '**/app/**',
  '../app/*',
  '../app/**',
  '../../app/*',
  '../../app/**',
  '../../../app/*',
  '../../../app/**',
];

const PURITY_MESSAGE =
  'Import boundary: /core and /sim are pure TypeScript and must run in Node. ' +
  'They may not import react, react-native, expo, a state library, or anything from /app. ' +
  'If you want to break this rule, the design is wrong somewhere else.';

const DETERMINISM_PROPERTIES = [
  {
    object: 'Math',
    property: 'random',
    message:
      'Determinism: Math.random is banned in /core and /sim. Take a value from the seeded PRNG in game state (see core/rng.ts) so that seed + intents replays byte-identically.',
  },
];

module.exports = tseslint.config(
  {
    ignores: [
      'node_modules/**',
      'dist/**',
      '.expo/**',
      'expo-env.d.ts',
      'coverage/**',
      '*.log',
    ],
  },

  // Expo's baseline for the whole repo (React, React Native, hooks, import resolution).
  expoConfig,

  // TypeScript rules everywhere, without type-aware linting (keeps `npm run lint` fast;
  // `npm run typecheck` is the type-aware pass).
  ...tseslint.configs.recommended,

  {
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'inline-type-imports' },
      ],
      'no-console': 'off',
      eqeqeq: ['error', 'always', { null: 'ignore' }],
    },
  },

  // ---------------------------------------------------------------------------
  // The purity rule. /core and /sim may not touch UI, platform, or /app.
  // ---------------------------------------------------------------------------
  {
    files: ['core/**/*.ts', 'sim/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: UI_RUNTIME_IMPORTS.map((name) => ({ name, message: PURITY_MESSAGE })),
          patterns: [
            { group: UI_RUNTIME_PATTERNS, message: PURITY_MESSAGE },
            { group: APP_PATTERNS, message: PURITY_MESSAGE },
          ],
        },
      ],
      'no-restricted-properties': ['error', ...DETERMINISM_PROPERTIES],
      'no-restricted-globals': [
        'error',
        { name: 'window', message: 'Purity: /core and /sim run in Node. There is no window.' },
        { name: 'document', message: 'Purity: /core and /sim run in Node. There is no document.' },
      ],
    },
  },

  // /core additionally may not read the clock: a replay must not depend on when it runs.
  // /sim is allowed to time itself for reporting.
  {
    files: ['core/**/*.ts'],
    ignores: ['core/**/*.test.ts'],
    rules: {
      'no-restricted-properties': [
        'error',
        ...DETERMINISM_PROPERTIES,
        {
          object: 'Date',
          property: 'now',
          message:
            'Determinism: /core may not read the clock. Pass a timestamp in on the intent if you need one, so replays stay identical.',
        },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: "NewExpression[callee.name='Date']",
          message:
            'Determinism: /core may not read the clock. Pass a timestamp in on the intent if you need one, so replays stay identical.',
        },
      ],
    },
  },

  // ---------------------------------------------------------------------------
  // The reverse direction: /app is a consumer of /core, and never of /sim.
  // ---------------------------------------------------------------------------
  {
    files: ['app/**/*.ts', 'app/**/*.tsx'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@sim/*', '@sim/**', '**/sim/*', '**/sim/**'],
              message:
                'Import boundary: /sim is a headless test harness. The app must not ship it.',
            },
          ],
        },
      ],
    },
  },

  // Node-side tooling.
  {
    files: ['scripts/**/*.ts', 'tests/**/*.ts', '*.config.ts', '*.config.js', 'eslint.config.js'],
    rules: {
      '@typescript-eslint/no-require-imports': 'off',
    },
  },
);
