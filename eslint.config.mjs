import nx from '@nx/eslint-plugin';
import typescriptParser from '@typescript-eslint/parser';
import typescriptPlugin from '@typescript-eslint/eslint-plugin';
import localRules from './tools/eslint/local-rules.mjs';
import { lineLimitExemptions } from './tools/eslint/file-globs.mjs';

const sourceFiles = ['**/*.{js,mjs,cjs,jsx,ts,tsx}'];
const typescriptFiles = ['**/*.{ts,tsx}'];
const ignoredFiles = [
  '**/node_modules/**',
  '**/dist/**',
  '**/.wrangler/**',
  '**/.expo/**',
  'apps/mobile/android/**',
  'apps/dashboard/src/routeTree.gen.ts',
  'apps/public/src/routeTree.gen.ts',
  'pnpm-lock.yaml',
];

export default [
  { ignores: ignoredFiles },
  {
    files: sourceFiles,
    plugins: { '@nx': nx, local: localRules },
    rules: {
      'max-lines': ['error', { max: 300, skipBlankLines: false, skipComments: false }],
      'no-warning-comments': ['error', { terms: ['TODO', 'FIXME', 'XXX'], location: 'anywhere' }],
      'no-console': 'error',
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'local/comment-policy': 'error',
      'local/require-spdx-for-provenance': 'error',
      '@nx/enforce-module-boundaries': ['error', {
        enforceBuildableLibDependency: false,
        allow: [],
        depConstraints: [
          { sourceTag: 'type:app', onlyDependOnLibsWithTags: ['type:lib'] },
          { sourceTag: 'layer:app-ui', onlyDependOnLibsWithTags: ['layer:api-client', 'layer:shared', 'layer:ui'] },
          { sourceTag: 'layer:api-client', onlyDependOnLibsWithTags: ['layer:api-client', 'layer:domain', 'layer:shared'] },
          { sourceTag: 'layer:server', onlyDependOnLibsWithTags: ['layer:server', 'layer:domain', 'layer:data', 'layer:shared'] },
          { sourceTag: 'layer:domain', onlyDependOnLibsWithTags: ['layer:domain', 'layer:shared'] },
          { sourceTag: 'layer:data', onlyDependOnLibsWithTags: ['layer:data', 'layer:shared'] },
          { sourceTag: 'layer:shared', onlyDependOnLibsWithTags: ['layer:shared'] },
          { sourceTag: 'layer:ui', onlyDependOnLibsWithTags: ['layer:ui', 'layer:shared'] },
        ],
      }],
    },
  },
  {
    files: typescriptFiles,
    languageOptions: {
      parser: typescriptParser,
      parserOptions: { ecmaVersion: 'latest', sourceType: 'module' },
    },
    plugins: { '@typescript-eslint': typescriptPlugin },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'no-unused-vars': 'off',
    },
  },
  {
    files: lineLimitExemptions,
    rules: { 'max-lines': 'off' },
  },
  {
    files: ['libs/observability/src/logger.ts'],
    rules: { 'no-console': 'off' },
  },
];
