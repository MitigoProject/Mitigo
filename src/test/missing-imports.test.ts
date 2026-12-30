// Regression guard for a whole class of production crashes that ESLint could
// not catch (the lint config only covers .ts/.tsx, not the app's .jsx pages):
// a symbol used in JSX without being imported resolves to `undefined` at
// runtime, the page throws "x is not defined", and the error boundary shows
// "This page didn't load". Two real cases: ConnectorsCard on /settings and
// REPORT_TEMPLATES on /rules + /project-settings.
import { ESLint } from "eslint";
import globals from "globals";
import { describe, expect, it } from "vitest";

const eslint = new ESLint({
  overrideConfigFile: true,
  overrideConfig: [
    {
      files: ["**/*.{js,jsx}"],
      languageOptions: {
        ecmaVersion: 2022,
        sourceType: "module",
        globals: { ...globals.browser, ...globals.node, ...globals.es2021 },
        parserOptions: { ecmaFeatures: { jsx: true } },
      },
      rules: { "no-undef": "error" },
    },
  ],
});

describe("client app has no undefined symbols", () => {
  it("every identifier used in src/mitigo is declared or imported", async () => {
    const results = await eslint.lintFiles(["src/mitigo"]);
    const problems = results.flatMap((r) =>
      r.messages
        .filter((m) => m.ruleId === "no-undef")
        .map((m) => `${r.filePath.replace(process.cwd() + "/", "")}:${m.line} ${m.message}`),
    );
    expect(problems).toEqual([]);
  }, 60000);
});
