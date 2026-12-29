import { describe, expect, it } from '@effect/vitest'
import * as Cause from 'effect/Cause'
import * as Data from 'effect/Data'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import { Decider } from '../src/index.ts'

class OrderNotOpen extends Data.TaggedError('OrderNotOpen')<{ readonly orderId: string }> {}
class DiscountLimitExceeded extends Data.TaggedError('DiscountLimitExceeded')<{
  readonly percent: number
}> {}
class EmptyOrderCannotClose extends Data.TaggedError('EmptyOrderCannotClose')<{
  readonly orderId: string
}> {}

type OrderCommand = Data.TaggedEnum<{
  OpenOrder: { readonly orderId: string }
  AddItem: { readonly sku: string }
  ApplyDiscount: { readonly orderId: string; readonly percent: number }
  CloseOrder: {}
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
  Empty: {}
  Open: {
    readonly orderId: string
    readonly items: ReadonlyArray<string>
    readonly discount: number
  }
  Closed: {}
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
      AddItem: ({ sku }, { items }) =>
        Effect.succeed(items.includes(sku) ? [] : [OrderEvent.ItemAdded({ sku })]),
      ApplyDiscount: ({ percent }) =>
        percent > 50
          ? Effect.fail(new DiscountLimitExceeded({ percent }))
          : Effect.succeed([OrderEvent.DiscountApplied({ percent })]),
      CloseOrder: (_, { orderId, items }) =>
        items.length === 0
          ? Effect.fail(new EmptyOrderCannotClose({ orderId }))
          : Effect.succeed([OrderEvent.OrderClosed({ orderId })]),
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

describe('Decider.make', () => {
  it.effect('preserves initialState and folds decided events into the next state', () =>
    Effect.gen(function* () {
      expect(OrderDecider.initialState).toStrictEqual(OrderState.Empty())

      const opened = yield* OrderDecider.decide(
        OrderCommand.OpenOrder({ orderId: 'o1' }),
        OrderDecider.initialState,
      )
      const openState = opened.reduce(OrderDecider.evolve, OrderDecider.initialState)

      expect(opened).toStrictEqual([OrderEvent.OrderOpened({ orderId: 'o1' })])
      expect(openState).toStrictEqual(OrderState.Open({ orderId: 'o1', items: [], discount: 0 }))
    }),
  )

  it.effect('returns empty events for ignored state/command pairs', () =>
    Effect.gen(function* () {
      const emptyEvents = yield* OrderDecider.decide(
        OrderCommand.AddItem({ sku: 'book-1' }),
        OrderDecider.initialState,
      )
      const closedEvents = yield* OrderDecider.decide(
        OrderCommand.CloseOrder(),
        OrderState.Closed(),
      )

      expect(emptyEvents).toStrictEqual([])
      expect(closedEvents).toStrictEqual([])
    }),
  )

  it.effect('supports distinct handlers and errors for the same command across states', () =>
    Effect.gen(function* () {
      const open = OrderState.Open({ orderId: 'o1', items: ['book-1'], discount: 0 })

      const emptyExit = yield* Effect.exit(
        OrderDecider.decide(
          OrderCommand.ApplyDiscount({ orderId: 'o1', percent: 10 }),
          OrderDecider.initialState,
        ),
      )
      const openExit = yield* Effect.exit(
        OrderDecider.decide(OrderCommand.ApplyDiscount({ orderId: 'o1', percent: 80 }), open),
      )

      expect(Exit.isFailure(emptyExit) && Cause.squash(emptyExit.cause)).toStrictEqual(
        new OrderNotOpen({ orderId: 'o1' }),
      )
      expect(Exit.isFailure(openExit) && Cause.squash(openExit.cause)).toStrictEqual(
        new DiscountLimitExceeded({ percent: 80 }),
      )
    }),
  )

  it.effect('keeps decide lazy so synchronous handler throws become Effect defects', () =>
    Effect.gen(function* () {
      const ThrowingDecider = Decider.make<OrderState, OrderCommand, OrderEvent>()({
        initialState: OrderState.Empty(),
        decide: {
          Empty: {
            OpenOrder: () => {
              throw new Error('boom')
            },
            _: Decider.ignore,
          },
          Open: { _: Decider.ignore },
          Closed: { _: Decider.ignore },
        },
        evolve: {
          Empty: { _: Decider.ignore },
          Open: { _: Decider.ignore },
          Closed: { _: Decider.ignore },
        },
      })

      const effect = ThrowingDecider.decide(
        OrderCommand.OpenOrder({ orderId: 'o1' }),
        ThrowingDecider.initialState,
      )
      const exit = yield* Effect.exit(effect)

      expect(Exit.isFailure(exit)).toBe(true)
      expect(Exit.isFailure(exit) && Cause.hasDies(exit.cause)).toBe(true)
    }),
  )

  it('returns the exact same state object for ignored events in evolve', () => {
    const empty = OrderDecider.initialState
    const open = OrderState.Open({ orderId: 'o1', items: [], discount: 0 })
    const closed = OrderState.Closed()

    expect(OrderDecider.evolve(empty, OrderEvent.OrderClosed({ orderId: 'o1' }))).toBe(empty)
    expect(OrderDecider.evolve(open, OrderEvent.OrderOpened({ orderId: 'o2' }))).toBe(open)
    expect(OrderDecider.evolve(closed, OrderEvent.ItemAdded({ sku: 'book-1' }))).toBe(closed)
  })

  it.effect('does not reach Object.prototype for absent tags like toString or constructor', () =>
    Effect.gen(function* () {
      type ProtoState = Data.TaggedEnum<{
        Idle: {}
      }>
      const ProtoState = Data.taggedEnum<ProtoState>()

      type ProtoCommand = Data.TaggedEnum<{
        toString: {}
        constructor: {}
      }>
      const ProtoCommand = Data.taggedEnum<ProtoCommand>()

      type ProtoEvent = Data.TaggedEnum<{
        toString: {}
        constructor: {}
      }>
      const ProtoEvent = Data.taggedEnum<ProtoEvent>()

      const ProtoDecider = Decider.make<ProtoState, ProtoCommand, ProtoEvent>()({
        initialState: ProtoState.Idle(),
        // @ts-expect-error Object.prototype keys like `constructor` clash with Partial<T> next to `_: ignore`; runtime lookup must still skip Object.prototype
        decide: { Idle: { _: Decider.ignore } },
        // @ts-expect-error Object.prototype keys like `constructor` clash with Partial<T> next to `_: ignore`; runtime lookup must still skip Object.prototype
        evolve: { Idle: { _: Decider.ignore } },
      })

      const idle = ProtoDecider.initialState

      expect(yield* ProtoDecider.decide(ProtoCommand.toString(), idle)).toStrictEqual([])
      expect(yield* ProtoDecider.decide(ProtoCommand.constructor(), idle)).toStrictEqual([])
      expect(ProtoDecider.evolve(idle, ProtoEvent.toString())).toBe(idle)
      expect(ProtoDecider.evolve(idle, ProtoEvent.constructor())).toBe(idle)
    }),
  )

  it.effect('treats unknown tags at runtime as no-ops even in rows without Decider.ignore', () =>
    Effect.gen(function* () {
      const open = OrderState.Open({ orderId: 'o1', items: [], discount: 0 })
      const unknownCommand: OrderCommand = JSON.parse('{"_tag":"UnknownCommand"}')
      const unknownEvent: OrderEvent = JSON.parse('{"_tag":"UnknownEvent"}')

      const events = yield* OrderDecider.decide(unknownCommand, open)
      expect(events).toStrictEqual([])

      type StrictState = Data.TaggedEnum<{ Active: { readonly name: string } }>
      const StrictState = Data.taggedEnum<StrictState>()
      type StrictCommand = Data.TaggedEnum<{ Rename: { readonly name: string } }>
      type StrictEvent = Data.TaggedEnum<{ Renamed: { readonly name: string } }>

      const StrictDecider = Decider.make<StrictState, StrictCommand, StrictEvent>()({
        decide: { Active: { Rename: () => Effect.succeed([]) } },
        evolve: { Active: { Renamed: ({ name }) => StrictState.Active({ name }) } },
      })

      const active = StrictState.Active({ name: 'a' })
      const unknownStrictEvent: StrictEvent = JSON.parse('{"_tag":"UnknownEvent"}')

      expect(StrictDecider.evolve(active, unknownStrictEvent)).toBe(active)
      expect(OrderDecider.evolve(open, unknownEvent)).toBe(open)
    }),
  )

  it.effect('does not reach Object.prototype for state tags like constructor', () =>
    Effect.gen(function* () {
      const protoState: OrderState = JSON.parse('{"_tag":"constructor"}')
      const keysCommand: OrderCommand = JSON.parse('{"_tag":"keys"}')
      const keysEvent: OrderEvent = JSON.parse('{"_tag":"keys"}')

      expect(OrderDecider.evolve(protoState, keysEvent)).toBe(protoState)
      expect(yield* OrderDecider.decide(keysCommand, protoState)).toStrictEqual([])
    }),
  )

  it('does not expose handlers at runtime', () => {
    expect('handlers' in OrderDecider).toBe(false)
    expect(Object.keys(OrderDecider)).not.toContain('handlers')
  })

  it.effect('omits initialState at runtime when not provided', () =>
    Effect.gen(function* () {
      type LabelState = Data.TaggedEnum<{
        Active: { readonly name: string }
        Removed: {}
      }>
      const LabelState = Data.taggedEnum<LabelState>()

      type LabelCommand = Data.TaggedEnum<{
        Rename: { readonly name: string }
        Remove: {}
      }>
      const LabelCommand = Data.taggedEnum<LabelCommand>()

      type LabelEvent = Data.TaggedEnum<{
        Renamed: { readonly name: string }
        Removed: {}
      }>
      const LabelEvent = Data.taggedEnum<LabelEvent>()

      const LabelDecider = Decider.make<LabelState, LabelCommand, LabelEvent>()({
        decide: {
          Active: {
            Rename: ({ name }, state) =>
              Effect.succeed(name === state.name ? [] : [LabelEvent.Renamed({ name })]),
            Remove: () => Effect.succeed([LabelEvent.Removed()]),
          },
          Removed: { _: Decider.ignore },
        },
        evolve: {
          Active: {
            Renamed: ({ name }) => LabelState.Active({ name }),
            Removed: () => LabelState.Removed(),
          },
          Removed: { _: Decider.ignore },
        },
      })

      expect('initialState' in LabelDecider).toBe(false)

      const active = LabelState.Active({ name: 'old' })
      const events = yield* LabelDecider.decide(LabelCommand.Rename({ name: 'new' }), active)
      expect(events).toStrictEqual([LabelEvent.Renamed({ name: 'new' })])
      expect(events.reduce(LabelDecider.evolve, active)).toStrictEqual(
        LabelState.Active({ name: 'new' }),
      )
    }),
  )

  it.effect('supports isTerminal alongside initialState without changing decide or evolve', () =>
    Effect.gen(function* () {
      const WithBoth = Decider.make<OrderState, OrderCommand, OrderEvent>()({
        initialState: OrderState.Empty(),
        isTerminal: OrderState.$is('Closed'),
        decide: {
          Empty: { _: Decider.ignore },
          Open: { _: Decider.ignore },
          Closed: {
            OpenOrder: ({ orderId }) => Effect.succeed([OrderEvent.OrderOpened({ orderId })]),
            _: Decider.ignore,
          },
        },
        evolve: {
          Empty: { _: Decider.ignore },
          Open: { _: Decider.ignore },
          Closed: {
            OrderOpened: ({ orderId }) => OrderState.Open({ orderId, items: [], discount: 0 }),
            _: Decider.ignore,
          },
        },
      })

      expect('isTerminal' in WithBoth).toBe(true)
      expect(WithBoth.isTerminal(OrderState.Empty())).toBe(false)
      expect(WithBoth.isTerminal(OrderState.Closed())).toBe(true)

      const events = yield* WithBoth.decide(
        OrderCommand.OpenOrder({ orderId: 'o1' }),
        OrderState.Closed(),
      )
      expect(events).toStrictEqual([OrderEvent.OrderOpened({ orderId: 'o1' })])
      expect(events.reduce(WithBoth.evolve, OrderState.Closed())).toStrictEqual(
        OrderState.Open({ orderId: 'o1', items: [], discount: 0 }),
      )
    }),
  )

  it('supports isTerminal without initialState and omits it when not provided', () => {
    expect('isTerminal' in OrderDecider).toBe(false)

    const WithTerminalOnly = Decider.make<OrderState, OrderCommand, OrderEvent>()({
      isTerminal: state => state._tag === 'Closed',
      decide: {
        Empty: { _: Decider.ignore },
        Open: { _: Decider.ignore },
        Closed: { _: Decider.ignore },
      },
      evolve: {
        Empty: { _: Decider.ignore },
        Open: { _: Decider.ignore },
        Closed: { _: Decider.ignore },
      },
    })

    expect('initialState' in WithTerminalOnly).toBe(false)
    expect('isTerminal' in WithTerminalOnly).toBe(true)
    expect(WithTerminalOnly.isTerminal(OrderState.Empty())).toBe(false)
    expect(WithTerminalOnly.isTerminal(OrderState.Closed())).toBe(true)
  })
})
