# fast-pdf — working rules

## Security checks

After every change to dependencies, run security:deps. After every change to
code that processes untrusted input, run security:code. A task is only done
when both pass without new findings, or the open findings are listed in the
final report.

How to apply this:

- `npm run security:deps` — `npm audit` for production dependencies (fails
  from severity "high"), then `osv-scanner scan source -r .` if osv-scanner is
  installed. `npm run security:code` — semgrep with the CWE Top 25, JavaScript
  and TypeScript rule sets. `npm run security` runs both. `npm run lint`
  carries the rules against slow regular expressions and belongs to the same
  check.
- Code that processes untrusted input is: `src/pdf/reader.ts` and
  `src/pdf/import.ts` (uploaded PDFs), `src/markdown/`, `src/svg/`,
  `src/images/`, `src/fonts/`, `src/zugferd/` (invoice XML), `src/dom/` and
  `src/types/css-color.ts`.
- If semgrep or osv-scanner is missing, say so in the final report and give
  the install command (`brew install semgrep`, `brew install osv-scanner`). Do
  not skip the step silently and do not install anything globally.
- Fix a real finding at its cause and add a test that fails without the fix.
- No silent suppression: a `nosemgrep` or `eslint-disable` needs a comment
  that says why the finding is a false positive.
- No `npm audit fix --force` and no major upgrade without asking first. Name
  the package, the vulnerability and what the upgrade would break.
- The scanners find known patterns. The weaknesses found in this package so
  far were found by measuring: feed the parser 20,000, 40,000 and 80,000
  characters of one repeated shape and see whether the time doubles or
  quadruples.
