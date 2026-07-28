/**
 * The architecture, asserted.
 *
 * ESLint enforces the import boundary and the ban on Math.random, but a lint
 * rule can be disabled with a comment and a lint run can be skipped. These
 * tests scan the source directly and fail the test suite, which is the one
 * thing nobody skips. They also catch an `eslint-disable` used to sneak past
 * the boundary.
 */

import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const repoRoot = join(__dirname, '..');

function sourceFilesIn(dir: string, extensions: readonly string[]): string[] {
  const found: string[] = [];
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return found;
  }
  for (const entry of entries) {
    if (entry === 'node_modules' || entry.startsWith('.')) continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      found.push(...sourceFilesIn(full, extensions));
    } else if (extensions.some((ext) => entry.endsWith(ext))) {
      found.push(full);
    }
  }
  return found.sort();
}

/**
 * Removes comments and string bodies so the scans below read code, not prose.
 *
 * Without this, a doc comment that *explains* the ban on Math.random reads as a
 * violation of it. Strings are blanked rather than deleted so that line and
 * column positions stay recognizable in a failure message.
 */
function stripCommentsAndStrings(source: string): string {
  let out = '';
  let i = 0;
  const n = source.length;

  while (i < n) {
    const two = source.slice(i, i + 2);

    if (two === '//') {
      while (i < n && source[i] !== '\n') i += 1;
      continue;
    }
    if (two === '/*') {
      i += 2;
      while (i < n && source.slice(i, i + 2) !== '*/') {
        if (source[i] === '\n') out += '\n';
        i += 1;
      }
      i += 2;
      continue;
    }

    const char = source[i] as string;
    if (char === '"' || char === "'" || char === '`') {
      const quote = char;
      i += 1;
      while (i < n && source[i] !== quote) {
        if (source[i] === '\\') i += 1;
        else if (source[i] === '\n') out += '\n';
        i += 1;
      }
      i += 1;
      // Keep an empty literal so `from ''` still parses as an import shape.
      out += `${quote}${quote}`;
      continue;
    }

    out += char;
    i += 1;
  }
  return out;
}

function read(file: string): { path: string; text: string; code: string } {
  const text = readFileSync(file, 'utf8');
  return {
    path: relative(repoRoot, file).split(sep).join('/'),
    text,
    code: stripCommentsAndStrings(text),
  };
}

/** Matches the module specifier of any static import or re-export. */
const IMPORT_PATTERN = /(?:^|\n)\s*(?:import|export)[\s\S]*?from\s+['"]([^'"]+)['"]/g;
/** Matches require() and dynamic import(). */
const REQUIRE_PATTERN = /(?:require|import)\s*\(\s*['"]([^'"]+)['"]\s*\)/g;

function importsOf(text: string): string[] {
  const specifiers: string[] = [];
  for (const pattern of [IMPORT_PATTERN, REQUIRE_PATTERN]) {
    pattern.lastIndex = 0;
    let match = pattern.exec(text);
    while (match !== null) {
      specifiers.push(match[1] as string);
      match = pattern.exec(text);
    }
  }
  return specifiers;
}

describe('the scanner itself', () => {
  // If the stripper is wrong, every guard below silently passes. Test it first.
  it('removes line comments', () => {
    expect(stripCommentsAndStrings('const a = 1; // Math.random()')).not.toMatch(/Math/);
  });

  it('removes block comments but keeps the line count', () => {
    const stripped = stripCommentsAndStrings('a\n/* Math.random\n banned */\nb');
    expect(stripped).not.toMatch(/Math/);
    expect(stripped.split('\n')).toHaveLength(4);
  });

  it('blanks string bodies', () => {
    expect(stripCommentsAndStrings("const a = 'Math.random';")).not.toMatch(/Math/);
    expect(stripCommentsAndStrings('const a = `Math.random`;')).not.toMatch(/Math/);
  });

  it('does not lose code after a string containing a slash-slash', () => {
    const stripped = stripCommentsAndStrings("fetch('https://x'); Math.random();");
    expect(stripped).toMatch(/Math\s*\.\s*random/);
  });

  it('does not lose code after an escaped quote', () => {
    expect(stripCommentsAndStrings("const a = 'it\\'s'; Math.random();")).toMatch(/Math/);
  });

  it('still sees real code', () => {
    expect(stripCommentsAndStrings('Math.random();')).toMatch(/Math\s*\.\s*random/);
  });
});

const coreFiles = sourceFilesIn(join(repoRoot, 'core'), ['.ts']).map(read);
const simFiles = sourceFilesIn(join(repoRoot, 'sim'), ['.ts']).map(read);
const appFiles = sourceFilesIn(join(repoRoot, 'app'), ['.ts', '.tsx']).map(read);
const pureFiles = [...coreFiles, ...simFiles];

const FORBIDDEN_IN_PURE = [
  /^react$/,
  /^react-dom(\/|$)/,
  /^react-native(\/|$)/,
  /^react-native-/,
  /^expo(\/|$)/,
  /^expo-/,
  /^@expo\//,
  /^zustand(\/|$)/,
  /(^|\/)app\//,
  /^\.\.?\/.*\bapp\b\//,
];

describe('directory layout', () => {
  it('has the four directories the architecture is built on', () => {
    for (const dir of ['core', 'content', 'sim', 'app']) {
      expect(statSync(join(repoRoot, dir)).isDirectory()).toBe(true);
    }
  });

  it('finds source files to check in each of them', () => {
    expect(coreFiles.length).toBeGreaterThan(0);
    expect(simFiles.length).toBeGreaterThan(0);
    expect(appFiles.length).toBeGreaterThan(0);
  });
});

describe('the purity rule: /core and /sim never import UI or platform code', () => {
  it.each(pureFiles.map((file) => file.path))('%s imports nothing forbidden', (path) => {
    const file = pureFiles.find((candidate) => candidate.path === path);
    const offenders = importsOf((file as { text: string }).text).filter((specifier) =>
      FORBIDDEN_IN_PURE.some((pattern) => pattern.test(specifier)),
    );
    expect(offenders).toEqual([]);
  });

  it('does not use eslint-disable to get around the boundary', () => {
    const offenders = pureFiles
      .filter((file) => /eslint-disable[^\n]*no-restricted-(imports|properties|globals|syntax)/.test(file.text))
      .map((file) => file.path);
    expect(offenders).toEqual([]);
  });
});

describe('determinism: no Math.random outside the seeded generator', () => {
  it.each(pureFiles.map((file) => file.path))('%s does not call Math.random', (path) => {
    const file = pureFiles.find((candidate) => candidate.path === path);
    expect((file as { code: string }).code).not.toMatch(/Math\s*\.\s*random/);
  });

  it('does not read the clock in /core', () => {
    const offenders = coreFiles
      .filter((file) => !file.path.endsWith('.test.ts'))
      .filter((file) => /Date\s*\.\s*now|new\s+Date\s*\(/.test(file.code))
      .map((file) => file.path);
    expect(offenders).toEqual([]);
  });
});

describe('routing', () => {
  // expo-router turns EVERY .ts/.tsx file under its root into a route. Routes
  // are therefore confined to app/routes, and app/ui and app/services sit
  // outside it. Dropping a component into app/routes would publish it as a
  // screen and put it in the sitemap.
  const routerRoot = join(repoRoot, 'app', 'routes');
  const routeFiles = sourceFilesIn(routerRoot, ['.ts', '.tsx']).map(read);

  it('points expo-router at app/routes', () => {
    const appJson = JSON.parse(readFileSync(join(repoRoot, 'app.json'), 'utf8'));
    expect(appJson.expo.extra.router.root).toBe('./app/routes');
  });

  it('has at least one route', () => {
    expect(routeFiles.length).toBeGreaterThan(0);
  });

  it.each(routeFiles.map((file) => file.path))('%s has a default export', (path) => {
    const file = routeFiles.find((candidate) => candidate.path === path);
    expect((file as { code: string }).code).toMatch(/export\s+default/);
  });

  it('keeps components and services out of the router root', () => {
    for (const dir of ['ui', 'services']) {
      expect(routeFiles.some((file) => file.path.includes(`/routes/${dir}/`))).toBe(false);
    }
  });
});

describe('the reverse direction: /app consumes /core, never the other way', () => {
  it('no file in /app imports the simulation harness', () => {
    const offenders = appFiles
      .filter((file) =>
        importsOf(file.text).some((specifier) => /(^|\/)sim\//.test(specifier) || specifier === '@sim'),
      )
      .map((file) => file.path);
    expect(offenders).toEqual([]);
  });

  it('/core does not know that money exists', () => {
    // Entitlements live in /app behind an interface. Gating content by asking a
    // purchase API inside game logic is how a rules engine becomes untestable.
    const offenders = pureFiles
      .filter((file) => /entitlement|revenuecat|purchase|hasFullVersion/i.test(file.code))
      .map((file) => file.path);
    expect(offenders).toEqual([]);
  });
});
