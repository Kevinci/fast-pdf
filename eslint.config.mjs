import js from "@eslint/js";
import tseslint from "typescript-eslint";
import globals from "globals";
import eslintConfigPrettier from "eslint-config-prettier";
import security from "eslint-plugin-security";
import regexp from "eslint-plugin-regexp";

export default tseslint.config(
  {
    ignores: [
      "dist/**",
      "coverage/**",
      "node_modules/**",
      "docs/demo.tw.css",
      ".claude/worktrees/**",
    ],
  },

  js.configs.recommended,

  ...tseslint.configs.recommended,

  {
    languageOptions: {
      globals: {
        ...globals.node,
        ...globals.browser,
      },
    },

    rules: {
      /**
       * PDF-Code darf Binary-RegEx enthalten
       * z.B. \x00
       */
      "no-control-regex": "off",

      /**
       * Variablenprüfung
       */
      "@typescript-eslint/no-unused-vars": [
        "warn",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
        },
      ],

      /**
       * any erlauben, aber melden
       */
      "@typescript-eslint/no-explicit-any": "warn",

      /**
       * Standard JS Regeln
       */
      "prefer-const": "error",
      "no-var": "error",
      "object-shorthand": "error",
    },
  },

  /**
   * Sicherheit: Schwachstellenklassen im eigenen Code (CWE), die ein
   * Abhängigkeits-Scan nicht sieht. Ergänzt `npm run security:code` (semgrep).
   *
   * eslint-plugin-security: der empfohlene Satz, die Regeln mit Bezug zu
   * diesem Paket als Fehler statt als Warnung.
   */
  security.configs.recommended,
  {
    plugins: { regexp },

    rules: {
      // CWE-1333 (ReDoS)
      "security/detect-unsafe-regex": "error",
      "security/detect-non-literal-regexp": "error",
      "regexp/no-super-linear-backtracking": "error",
      // Der quadratische Fall: ein Ausdruck ohne Anker, der an jeder Position
      // neu ansetzt. Genau das waren die Funde in svg/parse.ts und
      // pdf/reader.ts — die Regel oben erkennt ihn nicht.
      "regexp/no-super-linear-move": "error",

      // CWE-78, CWE-94, CWE-22
      "security/detect-child-process": "error",
      "security/detect-eval-with-expression": "error",
      "security/detect-non-literal-require": "error",
      "security/detect-non-literal-fs-filename": "error",

      "security/detect-buffer-noassert": "error",
      "security/detect-new-buffer": "error",
      "security/detect-pseudoRandomBytes": "error",
      "security/detect-bidi-characters": "error",

      /**
       * Aus, mit Begründung: die Regel meldet jeden Zugriff `x[i]` mit
       * variablem Index — in einem Paket, das Bytes liest, sind das 245
       * Treffer auf Typed Arrays und Schleifenzähler, keiner davon ein Fund.
       * Die Klasse dahinter (CWE-1321) entsteht hier an genau einer Art von
       * Stelle: ein Schlüssel aus einer gelesenen Datei wird in ein Objekt
       * geschrieben. Die ist über `setEntry()` in src/pdf/objects.ts
       * abgedeckt und in tests/reader-parsing.test.ts festgehalten.
       */
      "security/detect-object-injection": "off",
    },
  },

  /**
   * Library Code
   */
  {
    files: ["src/**/*.{ts,js}"],

    rules: {
      "no-console": "warn",
      "no-debugger": "error",
    },
  },

  /**
   * Tools / Beispiele dürfen console benutzen
   */
  {
    files: [
      "examples/**/*",
      "scripts/**/*",
      ".github/scripts/**/*",
      "bench/**/*",
      "docs/**/*",
      "tests/**/*",
    ],

    rules: {
      "no-console": "off",

      /**
       * Werkzeuge und Tests bauen Pfade und Ausdrücke aus eigenen Konstanten
       * und verarbeiten keine fremde Eingabe; ausgeliefert wird davon nur
       * scripts/install-skill.mjs, das ebenfalls nur feste Pfade kennt.
       */
      "security/detect-non-literal-fs-filename": "off",
      "security/detect-non-literal-regexp": "off",
      "regexp/no-super-linear-move": "off",
    },
  },

  /**
   * Prettier überschreibt Stilregeln
   */
  eslintConfigPrettier,
);
