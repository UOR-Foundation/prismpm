/**
 * An on-screen style edit on a page built from the design system (DK-54), as a change of utility classes (DK-53).
 * The panel and the plain-words reader speak tokens (`font-size: var(--text-lg)`); a page on the system says the same
 * with a class (`text-lg`), which the build compiles into prism.css and the design gate checks. So an edit to an
 * element whose classes are in index.html swaps one class of the same kind for another, and touches no stylesheet.
 *
 * Plain JavaScript with nothing of Node: the editor's page, its server and the tests read the same rules. Whether a
 * class is in the vocabulary is the design system's to say (design/utilities.mjs, `known`); the server asks it before
 * anything is written.
 */

const TEXT_SIZES = ['xs', 'sm', 'base', 'lg', 'xl', '2xl', '3xl', '4xl', '5xl', '6xl'];
const WEIGHTS = ['normal', 'medium', 'semibold', 'bold'];
const RADII = ['none', 'sm', 'md', 'lg', 'xl', 'full'];
const PLAIN = /^[A-Za-z0-9_-]+$/;

/**
 * The family of a class an edit replaces, by the property it sets: `font-size`, `font-weight`, `padding`,
 * `border-radius`, `color`, `background-color` or `display`; null for any other class, and for a class with a
 * prefix (`sm:p-4`, `hover:bg-muted`), which an on-screen edit leaves as it is. `roles` are the colour roles.
 */
export function familyOf(cls, roles) {
  if (!PLAIN.test(cls)) return null;
  let m = /^text-(.+)$/.exec(cls);
  if (m) return TEXT_SIZES.includes(m[1]) ? 'font-size' : roles.includes(m[1]) ? 'color' : null;
  m = /^font-(.+)$/.exec(cls);
  if (m) return WEIGHTS.includes(m[1]) ? 'font-weight' : null;
  if (/^p-\d+(?:\.\d+)?$/.test(cls)) return 'padding';
  if (cls === 'rounded' || /^rounded-(.+)$/.test(cls) && RADII.includes(cls.slice(8))) return 'border-radius';
  m = /^bg-(.+)$/.exec(cls);
  if (m) return roles.includes(m[1]) ? 'background-color' : null;
  if (cls === 'hidden') return 'display';
  return null;
}

/**
 * The class that says `prop: value` on the system, or null when the edit only removes (value null) or has no class.
 * `value` is what the panel sends: `var(--token)`, or `none` for display.
 */
export function utilityFor(prop, value, roles) {
  if (value === null) return null;
  if (prop === 'display') return value === 'none' ? 'hidden' : null;
  const m = /^var\(--([A-Za-z0-9_-]+)\)$/.exec(value);
  if (!m) return null;
  const token = m[1];
  if (prop === 'font-size') return /^text-/.test(token) && TEXT_SIZES.includes(token.slice(5)) ? token : null;
  if (prop === 'font-weight') return /^weight-/.test(token) && WEIGHTS.includes(token.slice(7)) ? `font-${token.slice(7)}` : null;
  if (prop === 'padding') return /^space-\d+$/.test(token) ? `p-${token.slice(6)}` : null;
  if (prop === 'border-radius') return /^radius-/.test(token) && RADII.includes(token.slice(7)) ? `rounded-${token.slice(7)}` : null;
  if (prop === 'color') return roles.includes(token) ? `text-${token}` : null;
  if (prop === 'background-color') return roles.includes(token) ? `bg-${token}` : null;
  return null;
}

/**
 * The element's class list after the edit: every class of the edit's family removed, then the new one added at the
 * end; every other class, and the order of those kept, as it was. Null when the edit has no class on the system.
 */
export function swapClass(classes, prop, value, roles) {
  const add = utilityFor(prop, value, roles);
  if (value !== null && add === null) return null;
  const kept = String(classes).split(/\s+/).filter(Boolean).filter((c) => familyOf(c, roles) !== prop);
  if (add) kept.push(add);
  return kept.join(' ');
}
