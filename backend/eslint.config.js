import js from '@eslint/js';
import globals from 'globals';

export default [
  {
    ignores: ['node_modules/**', 'prisma/migrations/**', 'coverage/**', 'dist/**'],
  },
  js.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
      globals: { ...globals.node },
    },
    rules: {
      // កូដមាន catch ច្រើនដែលមិនប្រើ parameter — មិនចាំបាច់ error
      'no-unused-vars': ['warn', { argsIgnorePattern: '^_', caughtErrors: 'none' }],
      // Bot ប្រើ console ដើម្បីបង្ហាញស្ថានភាពផ្ទាល់ — ទុកជា warning ក្រោយពេលប្តូរទៅ pino
      'no-console': 'off',
    },
  },
  {
    files: ['tests/**/*.js'],
    languageOptions: {
      globals: { ...globals.node },
    },
  },
];
