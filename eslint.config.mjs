import eslint from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      'dist/**',
      'dist-e2e-flags/**',
      'dist-extension/**',
      'dist-extension-test/**',
      'release/**',
      'native/target/**',
      'native/dist/**',
      'coverage/**',
      'node_modules/**',
      '.npm-cache/**',
      '.corepack/**',
    ],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        project: [
          './tsconfig.main.json',
          './tsconfig.renderer.json',
          './tsconfig.extension.json',
          './tsconfig.tests.json',
        ],
        tsconfigRootDir: import.meta.dirname,
      },
      globals: {
        ...globals.browser,
        ...globals.node,
      },
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': 'error',
      '@typescript-eslint/no-explicit-any': 'error',
      'no-restricted-syntax': [
        'error',
        {
          // React may run a state updater after the event, when currentTarget is already null.
          selector:
            'CallExpression[callee.name=/^set[A-Z]/] > :matches(ArrowFunctionExpression, FunctionExpression) MemberExpression[property.name="currentTarget"]',
          message:
            'Read event.currentTarget into a constant before the call; a state updater can run after the event.',
        },
        {
          // ADR 0013: a text read at module load keeps the language of that moment. Module load
          // runs top-level declarations and statements and the static parts of classes; instance
          // fields run per instance and are fine. A top-level IIFE is not caught.
          selector:
            ':matches(Program > VariableDeclaration, Program > ExportNamedDeclaration, Program > ExportDefaultDeclaration, Program > ExpressionStatement, PropertyDefinition[static=true], StaticBlock) CallExpression:matches([callee.name="messages"], [callee.property.name="messages"]):not(:function CallExpression, PropertyDefinition[static=false] CallExpression)',
          message:
            'Call messages() where the text is used, not at module load; wrap it in a function.',
        },
        {
          // Keeps the rule above able to see every call.
          selector: 'ImportSpecifier[imported.name="messages"]:not([local.name="messages"])',
          message: 'Import messages under its own name.',
        },
      ],
    },
  },
  {
    // The e2e-only fakes reach a build solely through the generated files of the e2e-flags
    // variant (features for the marker, e2e adapters for main's fakes). Any other import would compile them into dist/ or the renderer bundle.
    files: ['src/**/*.{ts,tsx}'],
    ignores: [
      'src/e2e-support/**',
      'src/shared/features.generated.ts',
      'src/main/e2e-adapters.generated.ts',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/e2e-support', '**/e2e-support/**'],
              message: 'Testattrappen aus src/e2e-support gehören nur in den e2e-flags-Build.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['**/*.{js,cjs,mjs}', '*.config.ts'],
    ...tseslint.configs.disableTypeChecked,
    rules: {
      ...tseslint.configs.disableTypeChecked.rules,
      '@typescript-eslint/no-require-imports': 'off',
    },
  },
);
