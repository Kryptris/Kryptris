// SPDX licence expressions for the licence gate (scripts/check-licenses.mjs) and the notices
// (scripts/generate-third-party-notices.mjs). Accepted is a single licence id or a disjunction
// "A OR B OR ..." (also the legacy "A/B" of older Cargo manifests) of which at least one
// alternative is allowed. AND, WITH, parentheses, "+" and anything else fail closed for a human
// review; a reviewed expression is accepted only through an exception entry for its package.

/** Reviewed exceptions: package name -> the exact expression and the licence terms Kryptris uses. */
export const LICENSE_EXCEPTIONS = new Map([
  [
    'compiler_builtins',
    {
      expression: 'MIT AND Apache-2.0 WITH LLVM-exception AND (MIT OR Apache-2.0)',
      note:
        'Teil der Rust-Standardbibliothek. MIT und Apache-2.0 mit LLVM-Ausnahme gelten zugleich ' +
        '(der Crate enthält Code aus LLVM compiler-rt); beide sind mit der GPL-3.0 vereinbar.',
    },
  ],
]);

const LICENSE_ID = /^[A-Za-z0-9][A-Za-z0-9.-]*$/u;
const OPERATOR = /^(?:AND|OR|WITH)$/iu;

/** The first allowed alternative, or null if none is allowed or the expression is no plain OR. */
export function chooseLicense(expression, allowed) {
  if (typeof expression !== 'string') return null;
  // Legacy Cargo syntax: "MIT/Apache-2.0" means "MIT OR Apache-2.0".
  const tokens = expression.replaceAll('/', ' OR ').trim().split(/\s+/u);
  if (tokens.length % 2 === 0) return null;
  for (let index = 1; index < tokens.length; index += 2) {
    if (tokens[index] !== 'OR') return null;
  }
  const alternatives = tokens.filter((_, index) => index % 2 === 0);
  // An operator keyword in an operand position ("MIT OR AND") is no SPDX expression.
  if (!alternatives.every((id) => LICENSE_ID.test(id) && !OPERATOR.test(id))) return null;
  return alternatives.find((id) => allowed.has(id)) ?? null;
}

/**
 * The licence Kryptris uses for a package: the chosen alternative, or for a reviewed exception
 * the exact expression; null if the package is not allowed.
 */
export function packageLicense(name, expression, allowed) {
  const exception = LICENSE_EXCEPTIONS.get(name);
  if (exception !== undefined && exception.expression === expression) {
    return { license: expression, note: exception.note };
  }
  const license = chooseLicense(expression, allowed);
  return license === null ? null : { license };
}
