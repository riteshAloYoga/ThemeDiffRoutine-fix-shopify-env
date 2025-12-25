module.exports = [
  // ignore some common folders
  {
    ignores: ["**/node_modules/**", ".vs/**", "out/**"],
  },
  // Apply to JS files
  {
    files: ["**/*.js"],
    languageOptions: {
      ecmaVersion: 2021,
      sourceType: "module",
    },
    linterOptions: {
      reportUnusedDisableDirectives: true,
    },
    rules: {
      // Basic rule set (keeps things permissive but helpful)
      'no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
      'no-console': 'off'
    },
  },
];

