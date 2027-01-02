// ESLint 10 flat config. Run with `npm run lint`. Formatting is Prettier's job (`npm run format`).
import eslint from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import { reactRefresh } from "eslint-plugin-react-refresh";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist/**", "node_modules/**", "vendor/**", "public/**", "e2e/.work/**"] },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: { ecmaVersion: 2020, globals: globals.browser },
    plugins: { "react-hooks": reactHooks, "react-refresh": reactRefresh.plugin },
    rules: {
      // the two classic hook rules; the plugin's newer React Compiler rules are not switched on
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
      "react-refresh/only-export-components": ["warn", { allowConstantExport: true }],
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
      "@typescript-eslint/no-explicit-any": "warn",
    },
  },
  // build scripts, config files and the browser tests' runner run in Node
  { files: ["scripts/**", "*.config.{js,mjs,ts}", "e2e/*.mjs"], languageOptions: { globals: globals.node } },
);
