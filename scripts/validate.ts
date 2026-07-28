/**
 * Content validator. Run with `npm run validate`.
 *
 * Walks every JSON file in /content, checks it against its schema, runs the
 * cross-field consistency checks, and fails loudly with a file-and-field
 * message. Runs in CI and before every gate.
 *
 * It deliberately walks the filesystem rather than importing content/index.ts,
 * so a file that exists on disk but was never wired into the bundle still gets
 * checked — and gets reported as unwired.
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildContentDatabase, ContentError, type ContentSource } from '../core/content/database';
import { KEYWORD_EFFECTS, KEYWORD_EFFECT_LIMIT } from '../core/content/schema';
import { DIM, GREEN, RED, RESET, YELLOW } from './ansi';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, '..');
const contentRoot = join(repoRoot, 'content');


function findJsonFiles(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      found.push(...findJsonFiles(full));
    } else if (entry.endsWith('.json')) {
      found.push(full);
    }
  }
  return found.sort();
}

function toPosix(path: string): string {
  return path.split(sep).join('/');
}

function main(): void {
  const problems: string[] = [];
  const warnings: string[] = [];

  // The keyword vocabulary cap is an architectural limit, so it is checked here
  // as well as in the test suite. Sixty bespoke card implementations is how this
  // project dies.
  if (KEYWORD_EFFECTS.length > KEYWORD_EFFECT_LIMIT) {
    problems.push(
      `keyword vocabulary is ${KEYWORD_EFFECTS.length} effects, over the v1 cap of ${KEYWORD_EFFECT_LIMIT}. ` +
        `Compose the new card from existing keywords or cut it.`,
    );
  }

  const files = findJsonFiles(contentRoot);
  if (files.length === 0) {
    problems.push('no JSON files found under /content');
  }

  const sources: ContentSource[] = [];
  for (const file of files) {
    const path = toPosix(relative(repoRoot, file));
    let data: unknown;
    try {
      data = JSON.parse(readFileSync(file, 'utf8'));
    } catch (error) {
      problems.push(`${path}: not valid JSON: ${(error as Error).message}`);
      continue;
    }
    sources.push({ path, data });
  }

  let cardCount = 0;
  try {
    const db = buildContentDatabase(sources);
    cardCount = db.cardList.length;
  } catch (error) {
    if (error instanceof ContentError) {
      problems.push(...error.problems);
    } else {
      throw error;
    }
  }

  // Every content file on disk should be bundled by content/index.ts.
  const indexSource = readFileSync(join(contentRoot, 'index.ts'), 'utf8');
  for (const source of sources) {
    if (!indexSource.includes(source.path)) {
      warnings.push(`${source.path} is not referenced in content/index.ts, so it is not bundled`);
    }
  }

  for (const warning of warnings) {
    console.warn(`${YELLOW}warn${RESET}  ${warning}`);
  }

  if (problems.length > 0) {
    console.error(`\n${RED}Content validation failed${RESET} (${problems.length} problem(s)):\n`);
    for (const problem of problems) {
      console.error(`  ${RED}✗${RESET} ${problem}`);
    }
    console.error('');
    process.exit(1);
  }

  console.log(
    `${GREEN}✓${RESET} content valid  ${DIM}${sources.length} file(s), ${cardCount} card(s), ` +
      `${KEYWORD_EFFECTS.length}/${KEYWORD_EFFECT_LIMIT} keyword effects used${RESET}`,
  );
  if (warnings.length > 0) {
    console.log(`${YELLOW}  ${warnings.length} warning(s)${RESET}`);
  }
}

main();
