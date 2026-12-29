/**
 * Typed `decide` and `evolve` state-transition tables for Effect.
 *
 * A `Decider` separates deciding which domain events a command produces
 * (`decide`) from folding each event into the next state (`evolve`),
 * optionally starting from an `initialState` and marking terminal states with
 * `isTerminal`. Handlers are written in two-level tables keyed by state tag
 * and then by command or event tag so TypeScript narrows every handler
 * automatically and types `decide(command, state)` with only the errors and
 * events of that pair.
 *
 * @since 0.1.0
 */

import * as Effect from 'effect/Effect'
import type * as Types from 'effect/Types'

/**
 * Marker used either as an entire state row (`Closed: Decider.ignore`) or
 * under `_` alongside at least one handler to leave unlisted commands or
 * events as no-ops.
 *
 * **When to use**
 *
 * Use `State: ignore` when a state ignores every command or event, and
 * `_: ignore` inside a state row that handles only a subset of commands or
 * events so the rest emit no events (`decide`) or return the state unchanged
 * (`evolve`).
 *
 * **Gotchas**
 *
 * When a new command or event is added later, ignored rows and rows that carry
 * `_: ignore` silently treat it as a no-op; omit `_: ignore` on active rows
 * where every new variant must be handled.
 *
 * @see {@link make} – builds a `Decider` from state-keyed tables
 *
 * @category symbols
 * @since 0.1.0
 */
export const ignore: unique symbol = Symbol.for('effect-decider/ignore')

/**
 * Type of the {@link ignore} row marker.
 *
 * @see {@link ignore}
 *
 * @category symbols
 * @since 0.1.0
 */
export type Ignore = typeof ignore

/**
 * Minimum shape of a state, command, or event variant handled by a `Decider`.
 *
 * **When to use**
 *
 * Use as a constraint in generic helpers that accept `Decider` states,
 * commands, or events (such as `Data.TaggedEnum` unions).
 *
 * @see {@link Decider}
 *
 * @category models
 * @since 0.1.0
 */
export type Tagged = { readonly _tag: string }

type AtLeastOne<T> = {
  [K in keyof T]: Pick<T, K> & Partial<T>
}[keyof T]

type Row<T> = Ignore | T | (AtLeastOne<T> & { readonly _: Ignore })

type NoExtraKeys<Table, StateTag extends string, InputTag extends string> = Readonly<
  Record<Exclude<keyof Table, StateTag>, never>
> & {
  readonly [SK in Extract<keyof Table, StateTag>]: Table[SK] extends Ignore
    ? Ignore
    : Readonly<Record<Exclude<keyof Table[SK], InputTag | '_'>, never>>
}

/**
 * State-by-command handler table accepted by {@link make} for `decide`.
 *
 * **When to use**
 *
 * Use when constraining or typing a `decide` table passed to {@link make}.
 *
 * **Details**
 *
 * Every state tag in `S` must be present. Each state row must either list
 * every command tag in `C`, list at least one command alongside `_: ignore`,
 * or be `ignore` itself to treat every command as a no-op returning `[]`.
 *
 * @see {@link make}
 * @see {@link EvolveTable}
 *
 * @category models
 * @since 0.1.0
 */
export type DecideTable<S extends Tagged, C extends Tagged, E extends Tagged> = {
  readonly [SK in Types.Tags<S>]: Row<{
    readonly [CK in Types.Tags<C>]: (
      command: Types.ExtractTag<C, CK>,
      state: Types.ExtractTag<S, SK>,
    ) => Effect.Effect<ReadonlyArray<E>, unknown>
  }>
}

/**
 * State-by-event handler table accepted by {@link make} for `evolve`.
 *
 * **When to use**
 *
 * Use when constraining or typing an `evolve` table passed to {@link make}.
 *
 * **Details**
 *
 * Every state tag in `S` must be present. Each state row must either list
 * every event tag in `E`, list at least one event alongside `_: ignore`, or be
 * `ignore` itself to return the same `state` object unchanged for every event.
 *
 * @see {@link make}
 * @see {@link DecideTable}
 *
 * @category models
 * @since 0.1.0
 */
export type EvolveTable<S extends Tagged, E extends Tagged> = {
  readonly [SK in Types.Tags<S>]: Row<{
    readonly [EK in Types.Tags<E>]: (
      event: Types.ExtractTag<E, EK>,
      state: Types.ExtractTag<S, SK>,
    ) => S
  }>
}

type Outcome<D, StateTag, CommandTag> = StateTag extends string
  ? CommandTag extends string
    ? D extends Readonly<Record<StateTag, infer StateRow>>
      ? StateRow extends Ignore
        ? never
        : StateRow extends Readonly<Record<CommandTag, (...args: never) => infer R>>
          ? R
          : never
      : never
    : never
  : never

type DecideError<D, StateTag, CommandTag> = Effect.Error<Outcome<D, StateTag, CommandTag>>

type DecideEvent<D, StateTag, CommandTag> =
  Outcome<D, StateTag, CommandTag> extends infer R
    ? R extends Effect.Effect<infer A, unknown>
      ? A extends ReadonlyArray<infer Ev>
        ? Ev
        : never
      : never
    : never

const TypeId = '~effect-decider/Decider'

/**
 * Structural supertype satisfied by every {@link Decider} returned by
 * {@link make} (with or without `initialState` or `isTerminal`, and after
 * object spread).
 *
 * **When to use**
 *
 * Use as a type parameter constraint in generic helpers that accept any
 * decider (`<T extends Decider.Any>`) together with {@link State},
 * {@link Command}, {@link Error}, and {@link Event}.
 *
 * @see {@link State} – extracts the full state union of a decider
 * @see {@link Command} – extracts the full command union of a decider
 * @see {@link Error} – extracts the error union of a `(state, command)` pair
 * @see {@link Event} – extracts the emitted event union of a `(state, command)` pair
 *
 * @category models
 * @since 0.3.0
 */
export interface Any {
  readonly [TypeId]: { readonly decide: object }
  readonly decide: (command: never, state: never) => unknown
  readonly evolve: (state: never, event: never) => Tagged
}

/**
 * Extracts the full state union of a {@link Decider} (`typeof MyDecider`).
 *
 * **When to use**
 *
 * Use in generic helpers constrained by {@link Any} or to read a decider's
 * state union without re-importing the domain type.
 *
 * **Details**
 *
 * Always resolves to the full state union `S`, even when the decider has a
 * narrowed `initialState`.
 *
 * @see {@link Any}
 * @see {@link Command} – extracts the full command union of a decider
 *
 * @category utility types
 * @since 0.3.0
 */
export type State<T extends Any> = Parameters<T['evolve']>[0]

/**
 * Extracts the full command union of a {@link Decider} (`typeof MyDecider`).
 *
 * **When to use**
 *
 * Use in generic helpers constrained by {@link Any} or to read a decider's
 * command union without re-importing the domain type.
 *
 * @see {@link Any}
 * @see {@link State} – extracts the full state union of a decider
 *
 * @category utility types
 * @since 0.3.0
 */
export type Command<T extends Any> = Parameters<T['decide']>[0]

/**
 * Extracts the domain error union that `decide(command, state)` can fail with
 * for a given state tag and command tag.
 *
 * **When to use**
 *
 * Use to name the refusal type of a {@link Decider} (`typeof MyDecider`) for a
 * specific state/command pair, a wider state union, or the whole decider.
 *
 * **Details**
 *
 * Ignored pairs resolve to `never`. When `StateTag` or `CommandTag` is omitted,
 * it defaults to the union of all state or command tags of `T`.
 *
 * @see {@link Event} – extracts the emitted event union for a pair
 * @see {@link Decider}
 *
 * @category utility types
 * @since 0.1.0
 */
export type Error<
  T extends Any,
  StateTag extends Types.Tags<State<T>> = Types.Tags<State<T>>,
  CommandTag extends Types.Tags<Command<T>> = Types.Tags<Command<T>>,
> = DecideError<T[typeof TypeId]['decide'], StateTag, CommandTag>

/**
 * Extracts the emitted event union that `decide(command, state)` can produce
 * for a given state tag and command tag.
 *
 * **When to use**
 *
 * Use to name the event union produced by a {@link Decider} (`typeof MyDecider`)
 * for a specific state/command pair, a wider state union, or the whole decider.
 *
 * **Details**
 *
 * This is the union of events `decide` can actually emit, which may be fewer
 * than the decider's full event union. Ignored pairs and handlers that always
 * fail resolve to `never`. When `StateTag` or `CommandTag` is omitted, it
 * defaults to the union of all state or command tags of `T`.
 *
 * @see {@link Error} – extracts the domain error union for a pair
 * @see {@link Decider}
 *
 * @category utility types
 * @since 0.1.0
 */
export type Event<
  T extends Any,
  StateTag extends Types.Tags<State<T>> = Types.Tags<State<T>>,
  CommandTag extends Types.Tags<Command<T>> = Types.Tags<Command<T>>,
> = DecideEvent<T[typeof TypeId]['decide'], StateTag, CommandTag>

/**
 * Represents a pure state-transition decider with a lazy `decide` function
 * typed per `(command, state)` pair and a total `evolve` fold. When created
 * with `initialState`, {@link make} returns an {@link InitializedDecider}.
 *
 * **When to use**
 *
 * Use as the model type for values returned by {@link make}. Generic helpers
 * that call `decide` should take `D` as a type parameter so that error types
 * survive; use {@link Any} to constrain helpers that only read types from a
 * decider.
 *
 * **Example** (Defining and running a decider)
 *
 * ```ts
 * import * as Data from 'effect/Data'
 * import * as Effect from 'effect/Effect'
 * import { Decider } from 'effect-decider'
 *
 * type State = Data.TaggedEnum<{
 *   Empty: {}
 *   Open: { readonly id: string }
 * }>
 * const State = Data.taggedEnum<State>()
 *
 * type Command = Data.TaggedEnum<{ Open: { readonly id: string } }>
 * const Command = Data.taggedEnum<Command>()
 *
 * type Event = Data.TaggedEnum<{ Opened: { readonly id: string } }>
 * const Event = Data.taggedEnum<Event>()
 *
 * const Door = Decider.make<State, Command, Event>()({
 *   initialState: State.Empty(),
 *   decide: {
 *     Empty: { Open: ({ id }) => Effect.succeed([Event.Opened({ id })]) },
 *     Open: Decider.ignore,
 *   },
 *   evolve: {
 *     Empty: { Opened: ({ id }) => State.Open({ id }) },
 *     Open: Decider.ignore,
 *   },
 * })
 * ```
 *
 * @see {@link make} – creates a `Decider`
 * @see {@link Error} – extracts the error union of a `(state, command)` pair
 * @see {@link Event} – extracts the emitted event union of a `(state, command)` pair
 *
 * @category models
 * @since 0.1.0
 */
export interface Decider<
  S extends Tagged,
  C extends Tagged,
  E extends Tagged,
  D extends DecideTable<S, C, E>,
> {
  /**
   * Internal type-level carrier for the `decide` table so {@link Error} and
   * {@link Event} continue to work after spreading a decider into a larger
   * object.
   */
  readonly [TypeId]: {
    readonly decide: D
    readonly _C?: Types.Contravariant<C>
  }

  /**
   * Decides which events a command produces in the given state, or fails with
   * the domain errors of that `(state, command)` handler.
   *
   * **Details**
   *
   * Wrapped in `Effect.suspend` so dispatch is lazy and synchronous throws
   * inside a handler become Effect defects rather than throwing at the call
   * site.
   */
  readonly decide: <K extends C, SS extends S>(
    command: K,
    state: SS,
  ) => Effect.Effect<
    ReadonlyArray<DecideEvent<D, Types.Tags<SS>, Types.Tags<K>>>,
    DecideError<D, Types.Tags<SS>, Types.Tags<K>>
  >

  /**
   * Folds one event into the next state, returning the same state object when
   * the event is ignored in that state.
   */
  readonly evolve: (state: S, event: E) => S
}

/**
 * Represents a {@link Decider} with a starting `initialState` whose narrow
 * variant type `I` is preserved.
 *
 * **When to use**
 *
 * Use as the model type for values returned by {@link make} when `initialState`
 * is provided.
 *
 * @see {@link Decider} – decider without a starting state
 * @see {@link make} – creates a `Decider` or `InitializedDecider`
 *
 * @category models
 * @since 0.1.0
 */
export interface InitializedDecider<
  S extends Tagged,
  C extends Tagged,
  E extends Tagged,
  D extends DecideTable<S, C, E>,
  I extends S = S,
> extends Decider<S, C, E, D> {
  /**
   * Starting state of the decider, keeping its narrow variant type.
   */
  readonly initialState: I
}

type Handler<I, S, O> = (input: I, state: S) => O
type HandlerTable<I, S, O> = Readonly<
  Record<
    string,
    Readonly<Record<string, Handler<I, S, O> | Ignore | undefined>> | Ignore | undefined
  >
>

const lookup = <I extends Tagged, S extends Tagged, O>(
  table: object,
  input: I,
  state: S,
): Handler<I, S, O> | undefined => {
  // Safe: `DecideTable` and `EvolveTable` guarantee every own function at `[state._tag][input._tag]` matches `(input, state) => O`.
  // oxlint-disable-next-line typescript/consistent-type-assertions
  const rows = table as HandlerTable<I, S, O>
  if (!Object.hasOwn(rows, state._tag)) {
    return undefined
  }
  const row = rows[state._tag]
  if (typeof row !== 'object' || !Object.hasOwn(row, input._tag)) {
    return undefined
  }

  const handler = row[input._tag]
  return typeof handler === 'function' ? handler : undefined
}

// Including `name` keeps `Predicate<S>` distinct from `(state: S) => boolean` so TypeScript still infers `T` for plain boolean functions in `T & Predicate<S>`.
interface Predicate<S> {
  (state: S): boolean
  readonly name: string
}

/**
 * Creates a typed {@link Decider} from state-keyed `decide` and `evolve`
 * tables, with optional `initialState` and `isTerminal`.
 *
 * **When to use**
 *
 * Use to define an aggregate or state machine whose commands and events are
 * tagged unions, keeping per-pair error and event inference without manual
 * overloads or handler parameter annotations. Omit `initialState` when the
 * aggregate is created externally and has no empty starting state, and pass
 * `isTerminal` when the aggregate has terminal states (it does not alter
 * `decide` or `evolve`).
 *
 * **Details**
 *
 * - Every variant of `S` must be present in both `decide` and `evolve`.
 * - Each state row must either list every command (or event), list at least one
 *   handler alongside `_: ignore`, or be `ignore` itself.
 * - Unknown state, command, or event keys fail to compile at the definition,
 *   including next to `_: ignore`.
 * - When `initialState` is provided, the returned object includes
 *   `initialState` with its narrow variant type; when omitted, the returned
 *   object has no `initialState` property at runtime or in its type.
 * - When `isTerminal` is provided, the returned object includes `isTerminal`
 *   with its exact function type (preserving type guards); when omitted, the
 *   returned object has no `isTerminal` property at runtime or in its type.
 * - Runtime dispatch checks `Object.hasOwn` so absent tags never reach
 *   `Object.prototype`.
 *
 * **Gotchas**
 *
 * - When TypeScript says "Property '_' is missing" on a state row, a command
 *   or event in that row has no handler. Add the missing handler, and use
 *   `_: ignore` only when the state should ignore it.
 * - With `exactOptionalPropertyTypes`, passing `initialState: undefined` or
 *   `isTerminal: undefined` is a compile error. Without it (the TypeScript
 *   default), it compiles and types `initialState` as a state even though the
 *   property is absent at run time, so reading it can crash; omit the field
 *   instead.
 * - `decide` handlers cannot require Effect services; load external data first
 *   and pass it in the command.
 * - A tag that bypasses the types at run time is a no-op; decode stored events
 *   with `Schema` before folding them.
 * - A command or event tag that collides with an `Object.prototype` property
 *   (such as `toString` or `constructor`) may fail to compile when omitted in
 *   a row that uses `_: ignore` (whole-row `ignore` is unaffected).
 * - TypeScript does not check that every event emitted by `decide` is handled
 *   by `evolve` in the state where it can occur.
 *
 * **Example** (Building a decider with ignored rows)
 *
 * ```ts
 * import * as Data from 'effect/Data'
 * import * as Effect from 'effect/Effect'
 * import { Decider } from 'effect-decider'
 *
 * class AlreadyClosed extends Data.TaggedError('AlreadyClosed')<{}> {}
 *
 * type State = Data.TaggedEnum<{
 *   Open: { readonly count: number }
 *   Closed: {}
 * }>
 * const State = Data.taggedEnum<State>()
 *
 * type Command = Data.TaggedEnum<{
 *   Increment: {}
 *   Close: {}
 * }>
 * const Command = Data.taggedEnum<Command>()
 *
 * type Event = Data.TaggedEnum<{
 *   Incremented: {}
 *   Closed: {}
 * }>
 * const Event = Data.taggedEnum<Event>()
 *
 * const Counter = Decider.make<State, Command, Event>()({
 *   initialState: State.Open({ count: 0 }),
 *   decide: {
 *     Open: {
 *       Increment: () => Effect.succeed([Event.Incremented()]),
 *       Close: () => Effect.succeed([Event.Closed()]),
 *     },
 *     Closed: {
 *       Increment: () => Effect.fail(new AlreadyClosed()),
 *       _: Decider.ignore,
 *     },
 *   },
 *   evolve: {
 *     Open: {
 *       Incremented: (_, { count }) => State.Open({ count: count + 1 }),
 *       Closed: () => State.Closed(),
 *     },
 *     Closed: Decider.ignore,
 *   },
 * })
 * ```
 *
 * @see {@link Decider} – the type this creates
 * @see {@link ignore} – row marker for no-op commands and events
 *
 * @category constructors
 * @since 0.1.0
 */
export const make = <S extends Tagged, C extends Tagged, E extends Tagged>() => {
  function build<
    const D extends DecideTable<S, C, E>,
    const V extends EvolveTable<S, E>,
    I extends S = never,
    T = unknown,
  >(definition: {
    readonly initialState?: I
    readonly isTerminal?: T & Predicate<S>
    readonly decide: D & NoExtraKeys<D, Types.Tags<S>, Types.Tags<C>>
    readonly evolve: V & NoExtraKeys<V, Types.Tags<S>, Types.Tags<E>>
  }): ([I] extends [never] ? Decider<S, C, E, D> : InitializedDecider<S, C, E, D, I>)
    & (unknown extends T ? unknown : { readonly isTerminal: T })
  function build<
    const D extends DecideTable<S, C, E>,
    const V extends EvolveTable<S, E>,
    I extends S = never,
    T extends (state: S) => boolean = never,
  >(definition: {
    readonly initialState?: I
    readonly isTerminal?: T
    readonly decide: D & NoExtraKeys<D, Types.Tags<S>, Types.Tags<C>>
    readonly evolve: V & NoExtraKeys<V, Types.Tags<S>, Types.Tags<E>>
  }): Decider<S, C, E, D> & { readonly initialState?: I; readonly isTerminal?: T } {
    const base: Decider<S, C, E, D> = {
      [TypeId]: { decide: definition.decide },
      decide: <K extends C, SS extends S>(command: K, state: SS) =>
        Effect.suspend(
          () =>
            lookup<
              K,
              SS,
              Effect.Effect<
                ReadonlyArray<DecideEvent<D, Types.Tags<SS>, Types.Tags<K>>>,
                DecideError<D, Types.Tags<SS>, Types.Tags<K>>
              >
            >(
              definition.decide,
              command,
              state,
            )?.(command, state) ?? Effect.succeed([]),
        ),
      evolve: (state: S, event: E): S =>
        lookup<E, S, S>(definition.evolve, event, state)?.(event, state) ?? state,
    }

    return {
      ...(definition.initialState !== undefined ? { initialState: definition.initialState } : {}),
      ...(definition.isTerminal !== undefined ? { isTerminal: definition.isTerminal } : {}),
      ...base,
    }
  }

  return build
}
