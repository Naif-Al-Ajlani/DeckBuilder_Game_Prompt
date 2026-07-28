/**
 * The bundled content database.
 *
 * /content is data. This file is the one exception: it lists the JSON files so
 * Metro can bundle them into the app, and hands them to the validator in /core.
 * If you add a JSON file to /content, add it here too — `npm run validate`
 * fails if a content file on disk is not wired in.
 *
 * Validation runs at import time. A content mistake crashes the app on launch
 * in development rather than producing a card that silently does nothing.
 */

import { buildContentDatabase, type ContentSource } from '../core/content/database';
import auditorCards from './cards/auditor.json';
import intakeHallEnemies from './enemies/intake-hall.json';
import act1Encounters from './encounters/act1.json';
import auditorCharacter from './characters/auditor.json';

const sources: readonly ContentSource[] = [
  { path: 'content/cards/auditor.json', data: auditorCards },
  { path: 'content/enemies/intake-hall.json', data: intakeHallEnemies },
  { path: 'content/encounters/act1.json', data: act1Encounters },
  { path: 'content/characters/auditor.json', data: auditorCharacter },
];

export const CONTENT = buildContentDatabase(sources);

export {
  requireCard,
  requireCharacter,
  requireEncounter,
  requireEnemy,
} from '../core/content/database';
export type { ContentDatabase } from '../core/content/database';
