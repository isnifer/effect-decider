# effect-decider

Typed `decide` and `evolve` state-transition tables for Effect, with per-pair error and event inference.

[![npm version](https://img.shields.io/npm/v/effect-decider)](https://www.npmjs.com/package/effect-decider)
[![CI](https://github.com/isnifer/effect-decider/actions/workflows/check.yml/badge.svg)](https://github.com/isnifer/effect-decider/actions/workflows/check.yml)
[![license](https://img.shields.io/npm/l/effect-decider)](./LICENSE)

## Why

A decider separates `decide` (command + state -> events) from `evolve` (state + event -> next state). The pattern was described by Jérémie Chassaing in [Functional Event Sourcing Decider](https://thinkbeforecoding.com/post/2021/12/17/functional-event-sourcing-decider). In `effect-decider`, `decide` returns an `Effect` so refusals are typed errors, and both functions are written as state-keyed tables.

- **Exhaustive transitions:** every state and every command or event is checked at compile time.
- **Narrowed handlers:** each cell receives the exact state and command or event variant without type annotations.
- **Per-pair return types:** `decide(command, state)` carries only the errors and events of that pair, not the union of the whole aggregate.

The library stores nothing: saving events and loading state is up to the caller.

## Install

```sh
npm install effect-decider effect
```

## Quick start

Define the states, commands, events, and domain error as tagged unions. Each variant carries a `_tag` so TypeScript can narrow every handler.

```ts
import * as Data from 'effect/Data'

class WrongPin extends Data.TaggedError('WrongPin')<{}> {}

type DoorState = Data.TaggedEnum<{
  Open: {}
  Locked: { readonly pin: string }
}>
const DoorState = Data.taggedEnum<DoorState>()

type DoorCommand = Data.TaggedEnum<{
  Lock: { readonly pin: string }
  Unlock: { readonly pin: string }
}>
const DoorCommand = Data.taggedEnum<DoorCommand>()

type DoorEvent = Data.TaggedEnum<{
  DoorLocked: { readonly pin: string }
  DoorUnlocked: {}
}>
const DoorEvent = Data.taggedEnum<DoorEvent>()
```

Build the decider with `decide` and `evolve` tables keyed by state tag. Each handler receives the narrowed command (or event) and state for its cell without parameter annotations.

```ts
import * as Effect from 'effect/Effect'
import { Decider } from 'effect-decider'

const Door = Decider.make<DoorState, DoorCommand, DoorEvent>()({
  initialState: DoorState.Open(),
  decide: {
    Open: {
      Lock: ({ pin }) => Effect.succeed([DoorEvent.DoorLocked({ pin })]),
      _: Decider.ignore,
    },

    Locked: {
      Unlock: (command, state) =>
        command.pin === state.pin
          ? Effect.succeed([DoorEvent.DoorUnlocked()])
          : Effect.fail(new WrongPin()),
      _: Decider.ignore,
    },
  },

  evolve: {
    Open: {
      DoorLocked: ({ pin }) => DoorState.Locked({ pin }),
      _: Decider.ignore,
    },

    Locked: {
      DoorUnlocked: () => DoorState.Open(),
      _: Decider.ignore,
    },
  },
})
```

Call `decide` with a command and current state, then fold the returned events with `reduce(Door.evolve, state)`.

```ts
const { locked, denied, unlocked } = Effect.runSync(
  Effect.gen(function* () {
    const lockEvents = yield* Door.decide(
      DoorCommand.Lock({ pin: '1234' }),
      Door.initialState,
    )
    const locked = lockEvents.reduce(Door.evolve, Door.initialState)

    const denied = yield* Effect.result(
      Door.decide(DoorCommand.Unlock({ pin: '0000' }), locked),
    )

    const unlockEvents = yield* Door.decide(
      DoorCommand.Unlock({ pin: '1234' }),
      locked,
    )
    const unlocked = unlockEvents.reduce(Door.evolve, locked)

    return { locked, denied, unlocked }
  }),
)
// locked:   { pin: '1234', _tag: 'Locked' }
// denied:   { _id: 'Result', _tag: 'Failure', failure: { _tag: 'WrongPin' } }
// unlocked: { _tag: 'Open' }
```

`decide` narrows its error and event types to the `(state, command)` pair you pass in. Use `Decider.Error` (and `Decider.Event` for emitted events) to read those types from the decider: `Unlock` can fail with `WrongPin` in `Locked`, and `never` in `Open`. Use `Decider.State` and `Decider.Command` to read the full state and command unions of a decider.

```ts
// WrongPin
type LockedUnlockError = Decider.Error<typeof Door, 'Locked', 'Unlock'>

// never
type OpenUnlockError = Decider.Error<typeof Door, 'Open', 'Unlock'>

type State = Decider.State<typeof Door>
type Command = Decider.Command<typeof Door>
```

## How `Decider.ignore` works

Every state must appear in both `decide` and `evolve`. Use `State: Decider.ignore` when a state ignores every command or event, and `_: Decider.ignore` inside a row that handles at least one command or event:

- In `decide`, any ignored command succeeds with `[]` (typed as `Effect<ReadonlyArray<never>, never>`).
- In `evolve`, any ignored event returns the same `state` object unchanged.

When TypeScript says "Property '_' is missing" on a state row, a command or event in that row has no handler. Add the missing handler, and use `_: Decider.ignore` only when the state should ignore it.

## What is checked for you

- **Exhaustive states:** omitting any state variant from `decide` or `evolve` fails to compile.
- **Exhaustive rows:** omitting a command or event from a row without `_: Decider.ignore` fails to compile, as do `{}` and a bare `{ _: Decider.ignore }` with no handlers.
- **No unknown keys:** misspelled command or event tags fail to compile, including next to `_: Decider.ignore`.
- **Narrowed handlers:** each handler receives the exact command or event variant and state variant for its cell.
- **Per-pair `decide` typing:** `decide(command, state)` returns only the emitted events and errors of that `(state, command)` pair, widening across unions and narrowing ignored pairs to `never`.
- **Survives object spread:** `Decider.Error` and `Decider.Event` still work after `{ ...decider, name }`.
- **Valid emitted events:** returning an event outside `Event` fails to compile.
- **Pure handlers (`R = never`):** `decide` handlers cannot require Effect services, so load data first and pass it in the command.
- **Optional `initialState`:** when provided, `initialState` keeps its narrow variant type; when omitted, the decider has no `initialState` property.
- **Optional `isTerminal`:** when provided, `isTerminal` keeps its exact function type (preserving type guards) and requires handling all states; when omitted, the decider has no `isTerminal` property.
- **Lazy `decide`:** `decide` wraps dispatch in `Effect.suspend`, so synchronous throws become Effect defects instead of throwing at the call site.

## What TypeScript cannot check

- **New variants under `Decider.ignore`:** adding a new command or event later is silently treated as a no-op in ignored rows and rows with `_: Decider.ignore`; rows without it require a handler.
- **Consistency between `decide` and `evolve`:** TypeScript does not check that every event emitted by `decide` is handled by `evolve` in the state where it occurs. Cover transitions with tests.
- **Unknown tags at run time:** a tag that bypasses the types is treated as a no-op in every row, so decode stored events with `Schema` before folding them.
- **Explicit `undefined` without `exactOptionalPropertyTypes`:** with the TypeScript default (`exactOptionalPropertyTypes: false`), passing `undefined` (or a value typed `S | undefined`) as `initialState` compiles and types `decider.initialState` as `S` even though the property is absent at run time, so reading it can crash. Omit the field instead.
- **Non-tagged unions:** `State`, `Command`, and `Event` must be discriminated unions with a `readonly _tag: string` field (such as `Data.TaggedEnum`).
- **`Object.prototype` tag names next to `_: Decider.ignore`:** a command or event tag that collides with an `Object.prototype` property (such as `toString` or `constructor`) may fail to compile when omitted in a row with `_: Decider.ignore` (whole-row `Decider.ignore` is unaffected).

## Compatibility

- **Effect:** `>=4.2.2 <5.0.0` (peer dependency, tested with `effect` 4.2.2)
- **TypeScript:** `>=5.7`, tested with 5.7 and 7.1
- **Node.js:** `>=22.19.0` (ESM), tested on the LTS lines 22, 24 and 26

## License

[MIT](./LICENSE)
