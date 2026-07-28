import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CONTENT } from '../../content';
import { shuffle, seedFromString, type RngState } from '../../core/rng';
import { KEYWORD_EFFECTS, KEYWORD_EFFECT_LIMIT, type Card } from '../../core/content/schema';
import { useEntitlements } from '../services/entitlements-context';
import { palette, radius, spacing, type } from '../ui/theme';

/**
 * M0 boot screen: a self-check, not a game.
 *
 * It exists to be tapped at the gate. Everything on it proves one thing the
 * rest of the project depends on — that the logic core is reachable from the
 * UI, that content validated at import time, that the same seed really does
 * produce the same shuffle, and that drag gestures move a card with no lag.
 *
 * M3 replaces this screen with the combat UI.
 */

const DEMO_DECK = ['strike', 'strike', 'strike', 'defend', 'defend', 'defend'];

function accentFor(card: Card): string {
  switch (card.type) {
    case 'attack':
      return palette.attack;
    case 'skill':
      return palette.skill;
    case 'power':
      return palette.power;
  }
}

/** A card, drawn with nothing but type, color, and a border. No art, by design. */
function CardFace({ card }: { card: Card }) {
  const accent = accentFor(card);
  return (
    <View style={[styles.card, { borderColor: accent }]}>
      <View style={styles.cardHeader}>
        <View style={[styles.costPill, { backgroundColor: accent }]}>
          <Text style={styles.costText}>{card.cost}</Text>
        </View>
        <Text style={styles.cardName} numberOfLines={1}>
          {card.name}
        </Text>
      </View>
      <Text style={[styles.cardType, { color: accent }]}>{card.type.toUpperCase()}</Text>
      <Text style={styles.cardText}>{card.text}</Text>
    </View>
  );
}

/** Drag me. Proves gesture-handler and Reanimated work in Expo Go before M3 needs them. */
function DragProof() {
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const lifted = useSharedValue(0);

  const pan = Gesture.Pan()
    .onBegin(() => {
      lifted.value = withSpring(1);
    })
    .onChange((event) => {
      x.value += event.changeX;
      y.value += event.changeY;
    })
    .onFinalize(() => {
      x.value = withSpring(0);
      y.value = withSpring(0);
      lifted.value = withSpring(0);
    });

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: x.value },
      { translateY: y.value },
      { scale: 1 + lifted.value * 0.08 },
      { rotateZ: `${x.value * 0.03}deg` },
    ],
  }));

  return (
    <GestureDetector gesture={pan}>
      <Animated.View style={[styles.dragCard, animatedStyle]}>
        <Text style={styles.dragCardText}>Drag me</Text>
        <Text style={styles.dragCardHint}>then let go</Text>
      </Animated.View>
    </GestureDetector>
  );
}

function CheckRow({ label, value, ok = true }: { label: string; value: string; ok?: boolean }) {
  return (
    <View style={styles.checkRow}>
      <Text style={[styles.checkMark, { color: ok ? palette.positive : palette.danger }]}>
        {ok ? '✓' : '✗'}
      </Text>
      <Text style={styles.checkLabel}>{label}</Text>
      <Text style={styles.checkValue} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

export default function BootScreen() {
  const insets = useSafeAreaInsets();
  const entitlements = useEntitlements();

  const [seed, setSeed] = useState<RngState>(() => seedFromString('m0'));
  const [shuffleCount, setShuffleCount] = useState(0);

  // Deterministic by construction: the same seed always gives this same order.
  const order = shuffle(seed, DEMO_DECK).value;

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[
        styles.content,
        { paddingTop: insets.top + spacing.lg, paddingBottom: insets.bottom + spacing.xxl },
      ]}
    >
      <Text style={styles.kicker}>MILESTONE 0 — FOUNDATION</Text>
      <Text style={styles.title}>Deckbuilder</Text>
      <Text style={styles.subtitle}>
        Working title. Nothing gets named until the setting is chosen.
      </Text>

      <Text style={styles.sectionHeading}>Self check</Text>
      <View style={styles.panel}>
        <CheckRow label="Logic core" value="pure TS, reachable from UI" />
        <CheckRow label="Content" value={`${CONTENT.cardList.length} cards validated at import`} />
        <CheckRow
          label="Keyword vocabulary"
          value={`${KEYWORD_EFFECTS.length} of ${KEYWORD_EFFECT_LIMIT} used`}
        />
        <CheckRow
          label="Entitlements"
          value={entitlements.hasFullVersion() ? 'full version (dev toggle)' : 'act 1 only'}
        />
        <CheckRow label="Gestures + animation" value="drag the card below" />
      </View>

      <Text style={styles.sectionHeading}>Determinism</Text>
      <View style={styles.panel}>
        <Text style={styles.paragraph}>
          One seeded generator lives in game state. The same seed replays the same run, every time —
          that is what makes saves, crash recovery, and the simulation harness possible.
        </Text>
        <Text style={styles.seedLine}>seed {seed}</Text>
        <View style={styles.orderRow}>
          {order.map((id, index) => (
            <View key={`${id}-${index}`} style={styles.orderChip}>
              <Text style={styles.orderChipText}>{id}</Text>
            </View>
          ))}
        </View>
        <Text style={styles.hint}>
          Shuffled {shuffleCount} time{shuffleCount === 1 ? '' : 's'}. Re-shuffling the same seed
          cannot change this order.
        </Text>
        <View style={styles.buttonRow}>
          <Pressable
            style={({ pressed }) => [styles.button, pressed && styles.buttonPressed]}
            onPress={() => setShuffleCount((count) => count + 1)}
          >
            <Text style={styles.buttonText}>Re-shuffle same seed</Text>
          </Pressable>
          <Pressable
            style={({ pressed }) => [
              styles.button,
              styles.buttonSecondary,
              pressed && styles.buttonPressed,
            ]}
            onPress={() => {
              setSeed((current) => (current + 1) >>> 0);
              setShuffleCount(0);
            }}
          >
            <Text style={styles.buttonText}>New seed</Text>
          </Pressable>
        </View>
      </View>

      <Text style={styles.sectionHeading}>Cards, with no art</Text>
      <View style={styles.cardRow}>
        {CONTENT.cardList.map((card) => (
          <CardFace key={card.id} card={card} />
        ))}
      </View>

      <Text style={styles.sectionHeading}>Drag test</Text>
      <View style={styles.dragArea}>
        <DragProof />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.background },
  content: { paddingHorizontal: spacing.lg, gap: spacing.sm },

  kicker: { ...type.label, color: palette.textSecondary },
  title: { ...type.display, color: palette.textPrimary },
  subtitle: { ...type.body, color: palette.textSecondary, marginBottom: spacing.md },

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
  checkMark: { ...type.heading },
  checkLabel: { ...type.body, color: palette.textPrimary, flexShrink: 0 },
  checkValue: { ...type.caption, color: palette.textSecondary, flex: 1, textAlign: 'right' },

  seedLine: { ...type.mono, color: palette.energy },
  orderRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  orderChip: {
    backgroundColor: palette.surfaceRaised,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  orderChipText: { ...type.caption, color: palette.textPrimary },

  buttonRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs },
  button: {
    flex: 1,
    backgroundColor: palette.skill,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    alignItems: 'center',
  },
  buttonSecondary: { backgroundColor: palette.surfaceRaised },
  buttonPressed: { opacity: 0.7 },
  buttonText: { ...type.label, color: palette.textPrimary },

  cardRow: { flexDirection: 'row', gap: spacing.md },
  card: {
    flex: 1,
    minHeight: 150,
    backgroundColor: palette.surface,
    borderRadius: radius.lg,
    borderWidth: 2,
    padding: spacing.md,
    gap: spacing.xs,
  },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  costPill: {
    width: 26,
    height: 26,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  costText: { ...type.label, color: palette.textInverse },
  cardName: { ...type.heading, color: palette.textPrimary, flex: 1 },
  cardType: { ...type.caption, letterSpacing: 1 },
  cardText: { ...type.body, color: palette.textSecondary, marginTop: spacing.xs },

  dragArea: {
    height: 200,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: palette.border,
  },
  dragCard: {
    width: 110,
    height: 150,
    borderRadius: radius.lg,
    backgroundColor: palette.surfaceRaised,
    borderWidth: 2,
    borderColor: palette.energy,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  dragCardText: { ...type.heading, color: palette.textPrimary },
  dragCardHint: { ...type.caption, color: palette.textSecondary },
});
