import { FlatCompat } from "@eslint/eslintrc";
// @ts-ignore -- no types for this plugin
import jsxA11y from "eslint-plugin-jsx-a11y";
import tseslint from "typescript-eslint";
// @ts-ignore -- no types for this plugin
import drizzle from "eslint-plugin-drizzle";

const compat = new FlatCompat({
  baseDirectory: import.meta.dirname,
});

export default tseslint.config(
  {
    // Generated output: .next is the Next.js build, next-env.d.ts is generated
    // by Next.js (its triple-slash references are intentional), coverage/ is
    // the vitest HTML report, and playwright-report/ + test-results/ are e2e
    // artifacts. ESLint's flat config does not read .gitignore, so list them.
    ignores: [
      ".next",
      "next-env.d.ts",
      "coverage",
      "playwright-report",
      "test-results",
    ],
  },
  ...compat.extends("next/core-web-vitals"),
  {
    files: ["**/*.tsx", "**/*.jsx"],
    rules: jsxA11y.flatConfigs.recommended.rules,
  },
  {
    files: ["**/*.ts", "**/*.tsx"],
    plugins: {
      drizzle,
    },
    extends: [
      ...tseslint.configs.recommended,
      ...tseslint.configs.recommendedTypeChecked,
      ...tseslint.configs.stylisticTypeChecked,
    ],
    rules: {
      "@typescript-eslint/array-type": "off",
      "@typescript-eslint/consistent-type-definitions": "off",
      "@typescript-eslint/consistent-type-imports": [
        "warn",
        { prefer: "type-imports", fixStyle: "inline-type-imports" },
      ],
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/require-await": "off",
      "@typescript-eslint/no-misused-promises": [
        "error",
        { checksVoidReturn: { attributes: false } },
      ],
      "drizzle/enforce-delete-with-where": [
        "error",
        { drizzleObjectName: ["db", "ctx.db"] },
      ],
      "drizzle/enforce-update-with-where": [
        "error",
        { drizzleObjectName: ["db", "ctx.db"] },
      ],
    },
  },
  {
    // Integration tests intentionally clear whole tables to reset shared
    // fixtures between cases; the production-safety drizzle guards (which
    // exist to stop accidental mass mutations in app code) don't apply here.
    files: ["tests/**/*.ts"],
    rules: {
      "drizzle/enforce-delete-with-where": "off",
      "drizzle/enforce-update-with-where": "off",
    },
  },
  {
    linterOptions: {
      reportUnusedDisableDirectives: true,
    },
    languageOptions: {
      parserOptions: {
        projectService: true,
      },
    },
  },
);
