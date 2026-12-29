# effect-decider

Typed `decide` / `evolve` state-transition tables for Effect. Define every state transition in one table per function, let TypeScript narrow each handler's command, event and state automatically, and keep `decide(command, state)` typed with only the errors and events of that pair.

## Install

```sh
npm install effect-decider effect
```

## Example

```ts
import * as Data from 'effect/Data'
import * as Effect from 'effect/Effect'
import { Decider } from 'effect-decider'

class OrderNotOpen extends Data.TaggedError('OrderNotOpen')<{ readonly orderId: string }> {}
class DiscountLimitExceeded extends Data.TaggedError('DiscountLimitExceeded')<{
  readonly percent: number
}> {}

type OrderCommand = Data.TaggedEnum<{
  OpenOrder: { readonly orderId: string }
  AddItem: { readonly sku: string }
  ApplyDiscount: { readonly orderId: string; readonly percent: number }
  CloseOrder: Record<never, never>
}>
const OrderCommand = Data.taggedEnum<OrderCommand>()

type OrderEvent = Data.TaggedEnum<{
  OrderOpened: { readonly orderId: string }
  ItemAdded: { readonly sku: string }
  DiscountApplied: { readonly percent: number }
  OrderClosed: { readonly orderId: string }
}>
const OrderEvent = Data.taggedEnum<OrderEvent>()

type OrderState = Data.TaggedEnum<{
  Empty: Record<never, never>
  Open: {
    readonly orderId: string
    readonly items: ReadonlyArray<string>
    readonly discount: number
  }
  Closed: Record<never, never>
}>
const OrderState = Data.taggedEnum<OrderState>()

const OrderDecider = Decider.make<OrderState, OrderCommand, OrderEvent>()({
  initialState: OrderState.Empty(),
  decide: {
    Empty: {
      OpenOrder: ({ orderId }) => Effect.succeed([OrderEvent.OrderOpened({ orderId })]),
      ApplyDiscount: ({ orderId }) => Effect.fail(new OrderNotOpen({ orderId })),
      _: Decider.ignore,
    },
    Open: {
      OpenOrder: () => Effect.succeed([]),
      AddItem: ({ sku }, state) =>
        Effect.succeed(state.items.includes(sku) ? [] : [OrderEvent.ItemAdded({ sku })]),
      ApplyDiscount: ({ percent }) =>
        percent > 50
          ? Effect.fail(new DiscountLimitExceeded({ percent }))
          : Effect.succeed([OrderEvent.DiscountApplied({ percent })]),
      CloseOrder: (_, { orderId }) => Effect.succeed([OrderEvent.OrderClosed({ orderId })]),
    },
    Closed: { _: Decider.ignore },
  },
  evolve: {
    Empty: {
      OrderOpened: ({ orderId }) => OrderState.Open({ orderId, items: [], discount: 0 }),
      _: Decider.ignore,
    },
    Open: {
      ItemAdded: ({ sku }, state) => OrderState.Open({ ...state, items: [...state.items, sku] }),
      DiscountApplied: ({ percent }, state) => OrderState.Open({ ...state, discount: percent }),
      OrderClosed: () => OrderState.Closed(),
      _: Decider.ignore,
    },
    Closed: { _: Decider.ignore },
  },
})

// Effect<ReadonlyArray<OrderEvent & { _tag: 'OrderOpened' }>, never>
const opened = OrderDecider.decide(
  OrderCommand.OpenOrder({ orderId: 'o1' }),
  OrderDecider.initialState,
)

// Effect<ReadonlyArray<OrderEvent & { _tag: 'DiscountApplied' }>, OrderNotOpen | DiscountLimitExceeded>
declare const anyState: OrderState
const discounted = OrderDecider.decide(
  OrderCommand.ApplyDiscount({ orderId: 'o1', percent: 20 }),
  anyState,
)

// Named pair types
type OpenDiscountError = Decider.Error<typeof OrderDecider, 'Open', 'ApplyDiscount'>
type OpenDiscountEvent = Decider.Event<typeof OrderDecider, 'Open', 'ApplyDiscount'>
```

## How `_: Decider.ignore` works

Every state must appear in both `decide` and `evolve`. Within a state row, every command (or event) must have a handler unless the row includes `_: Decider.ignore`:

- In `decide`, any command not listed in a row with `_: Decider.ignore` succeeds with `[]` (typed as `Effect<ReadonlyArray<never>, never>`).
- In `evolve`, any event not listed in a row with `_: Decider.ignore` returns the same `state` object unchanged.

## What the types guarantee

- **Exhaustive states:** omitting any state variant from `decide` or `evolve` fails to compile at the definition.
- **Exhaustive rows:** omitting a command or event from a row without `_: Decider.ignore` fails to compile at the definition.
- **No unknown keys:** misspelled command or event tags next to `_: Decider.ignore` fail to compile at the definition.
- **Narrowed handlers:** each handler receives the exact command/event variant and state variant for its cell without parameter annotations.
- **Per-pair `decide` typing:** `decide(command, state)` returns only the emitted event types and error types of that `(state, command)` handler (or their union when `state` or `command` is a wider union, and `never` for ignored pairs). `Decider.Error` and `Decider.Event` read those types from the decider's `handlers` property, so they continue to work even when a decider is spread into a larger object (such as `{ ...decider, isTerminal }`).
- **Valid emitted events:** a handler that returns an event outside `Event` fails to compile.
- **Optional `initialState` and lazy `decide`:** when `initialState` is provided it keeps its specific variant type; when omitted, the returned decider has no `initialState` property at runtime or in its type (passing `initialState: undefined` is a compile error). `decide` wraps dispatch in `Effect.suspend` so synchronous throws become Effect defects.

## What the types do not guarantee

- **Intentional omissions under `_: Decider.ignore`:** if you add a new command or event later, rows that carry `_: Decider.ignore` will silently treat it as a no-op; rows without `_: Decider.ignore` will require a handler.
- **Event/state consistency between `decide` and `evolve`:** TypeScript does not check that every event emitted by `decide` is handled by `evolve` in the state where it can occur; cover state transitions with tests.
- **Non-tagged unions:** `State`, `Command` and `Event` must be discriminated unions with a `readonly _tag: string` field (such as `Data.TaggedEnum`).
- **`Object.prototype` tag names next to `_: Decider.ignore`:** a command or event tag that collides with an `Object.prototype` property (such as `toString` or `constructor`) may fail to compile when omitted next to `_: Decider.ignore`, because plain object literals inherit those properties in TypeScript's type system.

## Compatibility

- **Effect:** `>=4.2.2 <5.0.0` (peer dependency, tested with `effect` 4.2.2)
- **TypeScript:** tested with TypeScript 7.1
- **Node.js:** `>=22.19.0` (ESM)

## License

[MIT](./LICENSE)
