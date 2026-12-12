module.exports = {
  root: true,
  ignorePatterns: ['**/node_modules/**', '**/dist/**', 'third-party-code/**'],
  parser: '@typescript-eslint/parser',
  plugins: ['@typescript-eslint'],
  extends: ['eslint:recommended', 'plugin:@typescript-eslint/strict'],
  env: {
    browser: true,
    node: true,
    es2022: true,
  },
  rules: {
    '@typescript-eslint/no-non-null-assertion': 'warn',
    '@typescript-eslint/no-unused-vars': [
      'warn',
      { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
    ],
    '@typescript-eslint/no-explicit-any': 'warn',
    '@typescript-eslint/no-dynamic-delete': 'warn',
    'prefer-const': 'warn',
    'no-useless-escape': 'warn',
    'no-control-regex': 'warn',
    'no-misleading-character-class': 'warn',
    'no-console': 'warn',
    // GPL compliance: third-party-code must never be imported by application code.
    // Reference-only directory — see docs/rendering/zettlr-reference-policy.md.
    'no-restricted-imports': [
      'error',
      {
        patterns: [
          {
            group: ['**/third-party-code/**'],
            message:
              'third-party-code/ contains GPL-3.0 reference code. Do not import into the application. See docs/rendering/zettlr-reference-policy.md.',
          },
        ],
      },
    ],
  },
  overrides: [
    {
      files: ['*.svelte'],
      parser: 'svelte-eslint-parser',
      parserOptions: {
        parser: '@typescript-eslint/parser',
      },
      extends: ['plugin:svelte/recommended'],
      rules: {
        'svelte/no-at-html-tags': 'warn',
        // A11y compile rules are enforced in UI review; not CI-blocking.
        'svelte/valid-compile': 'off',
        'svelte/no-unused-svelte-ignore': 'off',
      },
    },
    {
      files: ['packages/logger/**'],
      rules: {
        'no-console': 'off',
      },
    },
    {
      files: ['**/__tests__/**', '**/*.test.ts'],
      env: { jest: true },
      rules: {
        'no-console': 'off',
      },
    },
  ],
};
