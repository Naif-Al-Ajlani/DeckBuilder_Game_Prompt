/**
 * How `applyIntent` stays pure without drowning in spread syntax.
 *
 * Game state is declared `readonly` all the way down, because /app holds it and
 * a UI that writes to state directly is the exact bug the single-mutation-path
 * rule exists to prevent.
 *
 * Inside the engine, building each new state with nested spreads would be
 * unreadable and easy to get subtly wrong. So `applyIntent` deep-clones its
 * input once, mutates the clone freely through these Draft types, and returns
 * it. From the outside the function is still pure: same input, same output, the
 * argument untouched.
 *
 * `tests/purity.test.ts` asserts the input really is untouched, which is a
 * stronger guarantee than `readonly` — that one is erased at runtime.
 */

/** Recursively strips `readonly`, so engine code can assign into a cloned state. */
export type Draft<T> = T extends readonly (infer U)[]
  ? Draft<U>[]
  : T extends object
    ? { -readonly [K in keyof T]: Draft<T[K]> }
    : T;

/**
 * Deep-clones plain JSON-shaped data.
 *
 * Deliberately handles only what game state is allowed to contain: objects,
 * arrays, and primitives. If someone puts a Map, a Date, or a class instance
 * into state, this throws instead of silently producing a shallow copy that
 * aliases the original — and it throws at the moment the mistake is made, not
 * three turns later when two states share a mutable enemy.
 */
export function deepClone<T>(value: T): Draft<T> {
  if (value === null || typeof value !== 'object') {
    return value as Draft<T>;
  }

  if (Array.isArray(value)) {
    const copy = new Array(value.length);
    for (let i = 0; i < value.length; i += 1) {
      copy[i] = deepClone(value[i]);
    }
    return copy as Draft<T>;
  }

  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new Error(
      `Game state must be plain serializable data, but it contains a ${
        (value as object).constructor?.name ?? 'non-plain object'
      }. A save is JSON.stringify(state), so state may only hold objects, arrays, and primitives.`,
    );
  }

  const copy: Record<string, unknown> = {};
  for (const key of Object.keys(value as Record<string, unknown>)) {
    copy[key] = deepClone((value as Record<string, unknown>)[key]);
  }
  return copy as Draft<T>;
}
