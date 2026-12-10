// Enforces the TypeScript coding guidelines. New code must pass with zero errors.
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";

const STRICT = {
  "@typescript-eslint/no-explicit-any": "error",
  "@typescript-eslint/consistent-type-assertions": ["error", { assertionStyle: "never" }],
  "@typescript-eslint/no-non-null-assertion": "error",
  "max-lines": ["error", { max: 300, skipBlankLines: true, skipComments: true }],
  // Statements, not `a && f()` / `(x = 1), (y = 2)` tricks. Short-circuit and ternary calls stay allowed.
  "@typescript-eslint/no-unused-expressions": ["error", { allowShortCircuit: true, allowTernary: true }],
};

export default tseslint.config(
  { ignores: ["dist/**", "src-tauri/**", "node_modules/**", "scripts/**", "*.config.*"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["src/**/*.{ts,tsx}", "tests/**/*.ts"],
    plugins: { "react-hooks": reactHooks },
    rules: {
      ...STRICT,
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
      "@typescript-eslint/no-unused-vars": "off", // tsc noUnusedLocals/Parameters already covers this
    },
  },
  // Test doubles and fixtures may cast.
  { files: ["tests/**/*.ts"], rules: { "@typescript-eslint/consistent-type-assertions": "off", "@typescript-eslint/no-non-null-assertion": "off", "max-lines": "off" } },
);
