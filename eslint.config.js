import tseslint from 'typescript-eslint';

// House rules, mechanically enforced: no `any`, no type assertions (use `satisfies`), no
// non-null assertions, no inline suppressions, and type-aware dead-condition detection so an
// impossible check is deleted rather than shipped.
export default tseslint.config(
  {
    // scripts/ holds plain-JS dev utilities (visual smoke) outside any tsconfig; the
    // type-aware ruleset governs the TypeScript sources.
    ignores: ['**/dist/**', '**/node_modules/**', 'eslint.config.js', 'scripts/**'],
  },
  ...tseslint.configs.recommendedTypeChecked,
  {
    linterOptions: {
      noInlineConfig: true,
      reportUnusedDisableDirectives: 'error',
    },
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-non-null-assertion': 'error',
      '@typescript-eslint/consistent-type-assertions': [
        'error',
        { assertionStyle: 'never' },
      ],
      '@typescript-eslint/no-unnecessary-condition': 'error',
      '@typescript-eslint/switch-exhaustiveness-check': [
        'error',
        { considerDefaultExhaustiveForUnions: true },
      ],
    },
  },
);
