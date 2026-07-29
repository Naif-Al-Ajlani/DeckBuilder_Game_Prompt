import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CONTENT, requireCharacter, requireEnemy } from '../../content';
import { applyIntent, createGameState } from '../../core/intents';
import { playableCards } from '../../core/combat';
import { describeIntent } from '../../core/enemyAi';
import { seedFromString, type RngState } from '../../core/rng';
import { KEYWORD_EFFECTS, KEYWORD_EFFECT_LIMIT } from '../../core/content/schema';
import type { GameState, LogEntry } from '../../core/types';
import { useEntitlements } from '../services/entitlements-context';
import { palette, radius, spacing, type } from '../ui/theme';

/**
 * M1 developer readout.
 *
 * M1 is the combat core with no UI, so this is not the game — it is a window
 * onto the engine, to confirm on a real phone that the rules run, that content
 * loaded, and that a seed replays. There is nothing to play here.
 *
 * M3 replaces this screen with the actual combat UI: fanned hand, drag to
 * target, intents above each enemy.
 */

const ENCOUNTER_ID = 'intake-lien-holder';

/** Runs a whole case headlessly with a dumb bot, and hands back the log. */
function runHeadlessCase(seed: RngState): { log: readonly LogEntry[]; result: string } {
  const auditor = requireCharacter(CONTENT, 'auditor');
  let state: GameState = applyIntent(
    createGameState(seed),
    {
      type: 'startCombat',
      encounterId: ENCOUNTER_ID,
      characterId: 'auditor',
      deck: auditor.startingDeck,
    },
    CONTENT,
  );

  for (let turn = 0; turn < 100; turn += 1) {
    const combat = state.combat;
    if (combat === null || combat.phase !== 'player') break;

    for (let play = 0; play < 30; play += 1) {
      const current = state.combat;
      if (current === null || current.phase !== 'player') break;
      const options = playableCards(current, CONTENT);
      const choice = options[0];
      if (choice === undefined) break;
      const target = current.enemies.find((enemy) => enemy.hp > 0);
      state = applyIntent(
        state,
        {
          type: 'playCard',
          uid: choice.uid,
          ...(choice.card.targeting === 'enemy' && target !== undefined
            ? { targetId: target.id }
            : {}),
        },
        CONTENT,
      );
    }

    const afterPlays = state.combat;
    if (afterPlays === null || afterPlays.phase !== 'player') break;
    state = applyIntent(state, { type: 'endTurn' }, CONTENT);
  }

  const combat = state.combat;
  const result =
    combat === null
      ? 'no case'
      : combat.phase === 'won'
        ? `Case closed on turn ${combat.turn}. Standing left: ${combat.player.hp}.`
        : combat.phase === 'lost'
          ? `Struck off on turn ${combat.turn}.`
          : `Unfinished after turn ${combat.turn}.`;

  return { log: combat?.log ?? [], result };
}

function CheckRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.checkRow}>
      <Text style={styles.checkMark}>✓</Text>
      <Text style={styles.checkLabel}>{label}</Text>
      <Text style={styles.checkValue} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

function colorForLog(entry: LogEntry): string {
  switch (entry.kind) {
    case 'damage':
      return palette.health;
    case 'block':
      return palette.block;
    case 'status':
      return palette.power;
    case 'victory':
      return palette.positive;
    case 'defeat':
      return palette.danger;
    case 'turnStart':
    case 'enemyAction':
      return palette.textPrimary;
    default:
      return palette.textSecondary;
  }
}

export default function DevReadoutScreen() {
  const insets = useSafeAreaInsets();
  const entitlements = useEntitlements();
  const [seed, setSeed] = useState<RngState>(() => seedFromString('arrears-m1'));

  const fight = useMemo(() => runHeadlessCase(seed), [seed]);

  // The opening telegraph, to show intents are chosen before anyone acts.
  const opening = useMemo(() => {
    const auditor = requireCharacter(CONTENT, 'auditor');
    const state = applyIntent(
      createGameState(seed),
      {
        type: 'startCombat',
        encounterId: ENCOUNTER_ID,
        characterId: 'auditor',
        deck: auditor.startingDeck,
      },
      CONTENT,
    );
    const combat = state.combat;
    if (combat === null) return [];
    return combat.enemies.map((enemy) => ({
      name: enemy.name,
      hp: enemy.hp,
      color: enemy.color,
      telegraph: describeIntent(combat, enemy, requireEnemy(CONTENT, enemy.enemyId))?.text ?? '—',
    }));
  }, [seed]);

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[
        styles.content,
        { paddingTop: insets.top + spacing.lg, paddingBottom: insets.bottom + spacing.xxl },
      ]}
    >
      <Text style={styles.kicker}>MILESTONE 1 — COMBAT CORE</Text>
      <Text style={styles.title}>Arrears</Text>
      <Text style={styles.subtitle}>
        Collect on the debts the dead still owe. This screen is a developer readout, not the game —
        the combat UI arrives at M3.
      </Text>

      <Text style={styles.sectionHeading}>Self check</Text>
      <View style={styles.panel}>
        <CheckRow label="Cards" value={`${CONTENT.cardList.length} validated`} />
        <CheckRow label="Enemies" value={`${CONTENT.enemyList.length} validated`} />
        <CheckRow label="Encounters" value={`${CONTENT.encounterList.length} validated`} />
        <CheckRow
          label="Keywords"
          value={`${KEYWORD_EFFECTS.length} of ${KEYWORD_EFFECT_LIMIT} used`}
        />
        <CheckRow
          label="Entitlements"
          value={entitlements.hasFullVersion() ? 'full version (dev)' : 'act 1 only'}
        />
      </View>

      <Text style={styles.sectionHeading}>Opening telegraph</Text>
      <View style={styles.panel}>
        <Text style={styles.paragraph}>
          Every enemy commits to its next action before the Auditor can act. Nothing is hidden.
        </Text>
        {opening.map((enemy) => (
          <View key={enemy.name} style={styles.enemyRow}>
            <View style={[styles.silhouette, { backgroundColor: enemy.color }]} />
            <View style={styles.enemyText}>
              <Text style={styles.enemyName}>{enemy.name}</Text>
              <Text style={styles.enemyHp}>{enemy.hp} Standing</Text>
            </View>
            <Text style={styles.telegraph}>{enemy.telegraph}</Text>
          </View>
        ))}
      </View>

      <Text style={styles.sectionHeading}>Headless case</Text>
      <View style={styles.panel}>
        <Text style={styles.seedLine}>seed {seed}</Text>
        <Text style={styles.paragraph}>{fight.result}</Text>
        <Pressable
          style={({ pressed }) => [styles.button, pressed && styles.buttonPressed]}
          onPress={() => setSeed((current) => (current + 1) >>> 0)}
        >
          <Text style={styles.buttonText}>New seed</Text>
        </Pressable>
      </View>

      <Text style={styles.sectionHeading}>Log</Text>
      <View style={styles.panel}>
        {fight.log.slice(0, 60).map((entry, index) => (
          <Text key={index} style={[styles.logLine, { color: colorForLog(entry) }]}>
            <Text style={styles.logTurn}>{String(entry.turn).padStart(2, ' ')} </Text>
            {entry.text}
          </Text>
        ))}
        {fight.log.length > 60 ? (
          <Text style={styles.hint}>...and {fight.log.length - 60} more.</Text>
        ) : null}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.background },
  content: { paddingHorizontal: spacing.lg, gap: spacing.sm },

  kicker: { ...type.label, color: palette.textSecondary },
  title: { ...type.display, color: palette.textPrimary },
  subtitle: { ...type.body, color: palette.textSecondary, marginBottom: spacing.md, lineHeight: 21 },

  sectionHeading: {
    ...type.label,
    color: palette.textSecondary,
    marginTop: spacing.xl,
    marginBottom: spacing.xs,
  },

  panel: {
    backgroundColor: palette.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: palette.border,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  paragraph: { ...type.body, color: palette.textSecondary, lineHeight: 21 },
  hint: { ...type.caption, color: palette.textSecondary },

  checkRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  checkMark: { ...type.heading, color: palette.positive },
  checkLabel: { ...type.body, color: palette.textPrimary, flexShrink: 0 },
  checkValue: { ...type.caption, color: palette.textSecondary, flex: 1, textAlign: 'right' },

  enemyRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  silhouette: { width: 28, height: 36, borderRadius: radius.sm },
  enemyText: { flex: 1 },
  enemyName: { ...type.heading, color: palette.textPrimary },
  enemyHp: { ...type.caption, color: palette.health },
  telegraph: { ...type.label, color: palette.energy },

  seedLine: { ...type.mono, color: palette.energy },

  button: {
    backgroundColor: palette.surfaceRaised,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    alignItems: 'center',
    marginTop: spacing.xs,
  },
  buttonPressed: { opacity: 0.7 },
  buttonText: { ...type.label, color: palette.textPrimary },

  logLine: { ...type.caption, lineHeight: 18 },
  logTurn: { ...type.mono, color: palette.textSecondary },
});
