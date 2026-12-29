import * as Context from 'effect/Context'
import * as Data from 'effect/Data'
import * as Effect from 'effect/Effect'
import type * as Types from 'effect/Types'
import { describe, expect, it } from 'tstyche'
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
      AddItem: ({ sku }, state) =>
        Effect.succeed(state.items.includes(sku) ? [] : [OrderEvent.ItemAdded({ sku })]),
      ApplyDiscount: ({ percent }) =>
        percent > 50
          ? Effect.fail(new DiscountLimitExceeded({ percent }))
          : Effect.succeed([OrderEvent.DiscountApplied({ percent })]),
      CloseOrder: (_, state) =>
        state.items.length === 0
          ? Effect.fail(new EmptyOrderCannotClose({ orderId: state.orderId }))
          : Effect.succeed([OrderEvent.OrderClosed({ orderId: state.orderId })]),
    },
    Closed: Decider.ignore,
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
    Closed: Decider.ignore,
  },
})

declare const anyState: OrderState
declare const anyCommand: OrderCommand
declare const emptyState: Types.ExtractTag<OrderState, 'Empty'>
declare const openState: Types.ExtractTag<OrderState, 'Open'>
declare const closedState: Types.ExtractTag<OrderState, 'Closed'>
declare const inspectDecider: <
  S extends Decider.Tagged,
  C extends Decider.Tagged,
  E extends Decider.Tagged,
  D extends Decider.DecideTable<S, C, E>,
>(
  decider: Decider.Decider<S, C, E, D>,
) => { readonly s: S; readonly c: C; readonly e: E }
declare const runAny: <T extends Decider.Any>(
  decider: T,
  state: Decider.State<T>,
  command: Decider.Command<T>,
) => Decider.State<T>

const emptyEvolve = {
  Empty: Decider.ignore,
  Open: Decider.ignore,
  Closed: Decider.ignore,
} as const
const noEvents = () => Effect.succeed([])

describe('Decider', () => {
  it('preserves narrow initialState and per-pair decide types', () => {
    expect(OrderDecider.initialState).type.toBe<Types.ExtractTag<OrderState, 'Empty'>>()

    expect(OrderDecider.decide(OrderCommand.OpenOrder({ orderId: 'o1' }), emptyState)).type.toBe<
      Effect.Effect<ReadonlyArray<Types.ExtractTag<OrderEvent, 'OrderOpened'>>>
    >()

    expect(OrderDecider.decide(OrderCommand.OpenOrder({ orderId: 'o1' }), anyState)).type.toBe<
      Effect.Effect<ReadonlyArray<Types.ExtractTag<OrderEvent, 'OrderOpened'>>>
    >()

    expect(
      OrderDecider.decide(OrderCommand.ApplyDiscount({ orderId: 'o1', percent: 10 }), emptyState),
    ).type.toBe<Effect.Effect<ReadonlyArray<never>, OrderNotOpen>>()

    expect(
      OrderDecider.decide(OrderCommand.ApplyDiscount({ orderId: 'o1', percent: 10 }), openState),
    ).type.toBe<
      Effect.Effect<
        ReadonlyArray<Types.ExtractTag<OrderEvent, 'DiscountApplied'>>,
        DiscountLimitExceeded
      >
    >()
  })

  it('widens decide across state and command unions and narrows ignored pairs to never', () => {
    expect(
      OrderDecider.decide(OrderCommand.ApplyDiscount({ orderId: 'o1', percent: 10 }), anyState),
    ).type.toBe<
      Effect.Effect<
        ReadonlyArray<Types.ExtractTag<OrderEvent, 'DiscountApplied'>>,
        OrderNotOpen | DiscountLimitExceeded
      >
    >()

    expect(OrderDecider.decide(anyCommand, closedState)).type.toBe<
      Effect.Effect<ReadonlyArray<never>>
    >()

    expect(OrderDecider.decide(OrderCommand.AddItem({ sku: 's1' }), emptyState)).type.toBe<
      Effect.Effect<ReadonlyArray<never>>
    >()

    expect(OrderDecider.decide(OrderCommand.CloseOrder(), closedState)).type.toBe<
      Effect.Effect<ReadonlyArray<never>>
    >()
  })

  it('exposes Error and Event type helpers over a Decider', () => {
    expect<Decider.Error<typeof OrderDecider, 'Empty', 'ApplyDiscount'>>().type.toBe<OrderNotOpen>()
    expect<
      Decider.Error<typeof OrderDecider, 'Open', 'ApplyDiscount'>
    >().type.toBe<DiscountLimitExceeded>()
    expect<Decider.Error<typeof OrderDecider, Types.Tags<OrderState>, 'ApplyDiscount'>>().type.toBe<
      OrderNotOpen | DiscountLimitExceeded
    >()
    expect<Decider.Error<typeof OrderDecider>>().type.toBe<
      OrderNotOpen | DiscountLimitExceeded | EmptyOrderCannotClose
    >()

    expect<Decider.Event<typeof OrderDecider, 'Empty', 'OpenOrder'>>().type.toBe<
      Types.ExtractTag<OrderEvent, 'OrderOpened'>
    >()
    expect<Decider.Event<typeof OrderDecider, 'Empty', 'AddItem'>>().type.toBe<never>()
    expect<Decider.Event<typeof OrderDecider, 'Empty', 'ApplyDiscount'>>().type.toBe<never>()

    type OrderTable = Decider.DecideTable<OrderState, OrderCommand, OrderEvent>
    // @ts-expect-error does not satisfy the constraint
    expect<Decider.Error<typeof OrderDecider, 'Oepn', 'ApplyDiscount'>>().type.toBe<never>()
    // @ts-expect-error does not satisfy the constraint
    expect<Decider.Event<typeof OrderDecider, 'Open', 'AplyDiscount'>>().type.toBe<never>()
    // @ts-expect-error is missing the following properties from type 'Any'
    expect<Decider.Error<OrderTable>>().type.toBe<never>()

    const SpreadOrderDecider = { ...OrderDecider, isTerminal: OrderState.$is('Closed') }
    expect<
      Decider.Error<typeof SpreadOrderDecider, 'Empty', 'ApplyDiscount'>
    >().type.toBe<OrderNotOpen>()
    expect<
      Decider.Error<typeof SpreadOrderDecider, 'Open', 'ApplyDiscount'>
    >().type.toBe<DiscountLimitExceeded>()
    expect<Decider.Error<typeof SpreadOrderDecider>>().type.toBe<
      OrderNotOpen | DiscountLimitExceeded | EmptyOrderCannotClose
    >()
    expect<Decider.Event<typeof SpreadOrderDecider, 'Empty', 'OpenOrder'>>().type.toBe<
      Types.ExtractTag<OrderEvent, 'OrderOpened'>
    >()

    // @ts-expect-error Property 'handlers' does not exist
    ;(() => OrderDecider.handlers)()

    type WithoutHandlers = {
      readonly decide: typeof OrderDecider.decide
      readonly evolve: typeof OrderDecider.evolve
    }
    // @ts-expect-error Property '[TypeId]' is missing
    expect<Decider.Error<WithoutHandlers>>().type.toBe<never>()
    // @ts-expect-error Property '[TypeId]' is missing
    expect<Decider.Event<WithoutHandlers>>().type.toBe<never>()
  })

  it('rejects missing states, missing commands/events, and misspelled tags at definition', () => {
    Decider.make<OrderState, OrderCommand, OrderEvent>()({
      initialState: OrderState.Empty(),
      evolve: emptyEvolve,
      // @ts-expect-error Property 'Closed' is missing
      decide: {
        Empty: Decider.ignore,
        Open: Decider.ignore,
      },
    })

    Decider.make<OrderState, OrderCommand, OrderEvent>()({
      initialState: OrderState.Empty(),
      decide: {
        Empty: Decider.ignore,
        Open: Decider.ignore,
        Closed: Decider.ignore,
      },
      // @ts-expect-error Property 'Closed' is missing
      evolve: {
        Empty: Decider.ignore,
        Open: Decider.ignore,
      },
    })

    Decider.make<OrderState, OrderCommand, OrderEvent>()({
      initialState: OrderState.Empty(),
      evolve: emptyEvolve,
      decide: {
        Empty: Decider.ignore,
        Closed: Decider.ignore,
        // Missing CloseOrder without `_: ignore`
        // @ts-expect-error Property '_' is missing
        Open: {
          OpenOrder: noEvents,
          AddItem: noEvents,
          ApplyDiscount: noEvents,
        },
      },
    })

    Decider.make<OrderState, OrderCommand, OrderEvent>()({
      initialState: OrderState.Empty(),
      decide: {
        Empty: Decider.ignore,
        Open: Decider.ignore,
        Closed: Decider.ignore,
      },
      evolve: {
        Empty: Decider.ignore,
        Closed: Decider.ignore,
        // Missing OrderClosed without `_: ignore`
        // @ts-expect-error Property '_' is missing
        Open: {
          OrderOpened: (_, state) => state,
          ItemAdded: (_, state) => state,
          DiscountApplied: (_, state) => state,
        },
      },
    })

    Decider.make<OrderState, OrderCommand, OrderEvent>()({
      initialState: OrderState.Empty(),
      evolve: emptyEvolve,
      decide: {
        Empty: {
          OpenOrder: noEvents,
          // @ts-expect-error is not assignable to type 'never'
          OpenOdrer: noEvents,
          _: Decider.ignore,
        },
        Open: Decider.ignore,
        Closed: Decider.ignore,
      },
    })

    Decider.make<OrderState, OrderCommand, OrderEvent>()({
      initialState: OrderState.Empty(),
      decide: {
        Empty: Decider.ignore,
        Open: Decider.ignore,
        Closed: Decider.ignore,
      },
      evolve: {
        Empty: {
          OrderOpened: (_, state) => state,
          // @ts-expect-error is not assignable to type 'never'
          OrderOpned: (_event: never, state: OrderState) => state,
          _: Decider.ignore,
        },
        Open: Decider.ignore,
        Closed: Decider.ignore,
      },
    })
  })

  it('rejects invalid emitted events and Object.prototype handler signatures', () => {
    Decider.make<OrderState, OrderCommand, OrderEvent>()({
      initialState: OrderState.Empty(),
      evolve: emptyEvolve,
      decide: {
        Empty: {
          // @ts-expect-error NotAnOrderEvent
          OpenOrder: () => Effect.succeed([{ _tag: 'NotAnOrderEvent' as const }]),
          _: Decider.ignore,
        },
        Open: Decider.ignore,
        Closed: Decider.ignore,
      },
    })

    type ProtoState = Data.TaggedEnum<{ A: {} }>
    const ProtoState = Data.taggedEnum<ProtoState>()
    type ProtoCommand = Data.TaggedEnum<{ toString: {} }>
    type ProtoEvent = Data.TaggedEnum<{ Done: {} }>

    Decider.make<ProtoState, ProtoCommand, ProtoEvent>()({
      initialState: ProtoState.A(),
      evolve: { A: Decider.ignore },
      decide: {
        // @ts-expect-error Type 'string' is not assignable to type 'Effect
        A: {
          toString: () => 'x',
          _: Decider.ignore,
        },
      },
    })
  })

  it('rejects handlers whose Effect requires a service', () => {
    class PricingService extends Context.Service<
      PricingService,
      { readonly maxDiscount: number }
    >()('PricingService') {}

    Decider.make<OrderState, OrderCommand, OrderEvent>()({
      initialState: OrderState.Empty(),
      evolve: emptyEvolve,
      decide: {
        Empty: {
          OpenOrder: ({ orderId }) =>
            // @ts-expect-error Type 'PricingService' is not assignable to type 'never'
            // @effect-diagnostics-next-line missingEffectContext:off
            Effect.gen(function* () {
              yield* PricingService
              return [OrderEvent.OrderOpened({ orderId })]
            }),
          _: Decider.ignore,
        },
        Open: Decider.ignore,
        Closed: Decider.ignore,
      },
    })
  })

  it('supports deciders without initialState and rejects explicit undefined', () => {
    class RenameRefused extends Data.TaggedError('RenameRefused')<{ readonly label: string }> {}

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
          Rename: ({ name }) =>
            name === ''
              ? Effect.fail(new RenameRefused({ label: name }))
              : Effect.succeed([LabelEvent.Renamed({ name })]),
          Remove: () => Effect.succeed([LabelEvent.Removed()]),
        },
        Removed: Decider.ignore,
      },
      evolve: {
        Active: {
          Renamed: ({ name }) => LabelState.Active({ name }),
          Removed: () => LabelState.Removed(),
        },
        Removed: Decider.ignore,
      },
    })

    // @ts-expect-error Property 'initialState' does not exist
    ;(() => LabelDecider.initialState)()

    expect<Decider.Error<typeof LabelDecider, 'Active', 'Rename'>>().type.toBe<RenameRefused>()
    expect<Decider.Error<typeof LabelDecider, 'Removed', 'Rename'>>().type.toBe<never>()
    expect<Decider.Event<typeof LabelDecider, 'Active', 'Rename'>>().type.toBe<
      Types.ExtractTag<LabelEvent, 'Renamed'>
    >()
    expect<Decider.Error<typeof LabelDecider>>().type.toBe<RenameRefused>()

    const SpreadLabelDecider = { ...LabelDecider, isTerminal: LabelState.$is('Removed') }
    expect<
      Decider.Error<typeof SpreadLabelDecider, 'Active', 'Rename'>
    >().type.toBe<RenameRefused>()
    expect<Decider.Event<typeof SpreadLabelDecider, 'Active', 'Rename'>>().type.toBe<
      Types.ExtractTag<LabelEvent, 'Renamed'>
    >()

    // @ts-expect-error Types of property 'initialState' are incompatible
    Decider.make<LabelState, LabelCommand, LabelEvent>()({
      initialState: undefined,
      decide: { Active: Decider.ignore, Removed: Decider.ignore },
      evolve: { Active: Decider.ignore, Removed: Decider.ignore },
    })
  })

  it('supports optional isTerminal across all combinations and preserves type guards', () => {
    // @ts-expect-error Property 'isTerminal' does not exist
    ;(() => OrderDecider.isTerminal)()

    const isClosed = OrderState.$is('Closed')

    const WithBoth = Decider.make<OrderState, OrderCommand, OrderEvent>()({
      initialState: OrderState.Empty(),
      isTerminal: isClosed,
      decide: {
        Empty: {
          ApplyDiscount: ({ orderId }) => Effect.fail(new OrderNotOpen({ orderId })),
          _: Decider.ignore,
        },
        Open: Decider.ignore,
        Closed: Decider.ignore,
      },
      evolve: emptyEvolve,
    })

    expect(WithBoth.initialState).type.toBe<Types.ExtractTag<OrderState, 'Empty'>>()
    expect(WithBoth.isTerminal).type.toBe<typeof isClosed>()
    expect<Decider.Error<typeof WithBoth, 'Empty', 'ApplyDiscount'>>().type.toBe<OrderNotOpen>()

    if (WithBoth.isTerminal(anyState)) {
      expect(anyState).type.toBe<Types.ExtractTag<OrderState, 'Closed'>>()
    }

    const WithTerminalOnly = Decider.make<OrderState, OrderCommand, OrderEvent>()({
      isTerminal: state => {
        expect(state).type.toBe<OrderState>()
        return state._tag === 'Closed'
      },
      decide: {
        Empty: {
          ApplyDiscount: ({ orderId }) => Effect.fail(new OrderNotOpen({ orderId })),
          _: Decider.ignore,
        },
        Open: Decider.ignore,
        Closed: Decider.ignore,
      },
      evolve: emptyEvolve,
    })

    // @ts-expect-error Property 'initialState' does not exist
    ;(() => WithTerminalOnly.initialState)()
    expect(WithTerminalOnly.isTerminal).type.toBe<
      (state: OrderState) => state is Types.ExtractTag<OrderState, 'Closed'>
    >()
    expect<
      Decider.Error<typeof WithTerminalOnly, 'Empty', 'ApplyDiscount'>
    >().type.toBe<OrderNotOpen>()

    // @ts-expect-error Types of property 'isTerminal' are incompatible
    Decider.make<OrderState, OrderCommand, OrderEvent>()({
      isTerminal: undefined,
      decide: {
        Empty: Decider.ignore,
        Open: Decider.ignore,
        Closed: Decider.ignore,
      },
      evolve: emptyEvolve,
    })

    const onlyClosed = (state: Types.ExtractTag<OrderState, 'Closed'>) => state._tag === 'Closed'

    Decider.make<OrderState, OrderCommand, OrderEvent>()({
      // @ts-expect-error Types of parameters 'state' and 'state' are incompatible
      isTerminal: onlyClosed,
      decide: {
        Empty: Decider.ignore,
        Open: Decider.ignore,
        Closed: Decider.ignore,
      },
      evolve: emptyEvolve,
    })

    Decider.make<OrderState, OrderCommand, OrderEvent>()({
      // @ts-expect-error Type 'string' is not assignable to type 'boolean'
      isTerminal: state => state._tag,
      decide: {
        Empty: Decider.ignore,
        Open: Decider.ignore,
        Closed: Decider.ignore,
      },
      evolve: emptyEvolve,
    })

    const isPlainTerminal = (state: OrderState): boolean => state._tag === 'Closed'

    const PlainWithInitial = Decider.make<OrderState, OrderCommand, OrderEvent>()({
      initialState: OrderState.Empty(),
      isTerminal: isPlainTerminal,
      decide: {
        Empty: Decider.ignore,
        Open: Decider.ignore,
        Closed: Decider.ignore,
      },
      evolve: emptyEvolve,
    })
    expect(PlainWithInitial.isTerminal).type.toBe<(state: OrderState) => boolean>()

    const PlainWithoutInitial = Decider.make<OrderState, OrderCommand, OrderEvent>()({
      isTerminal: isPlainTerminal,
      decide: {
        Empty: Decider.ignore,
        Open: Decider.ignore,
        Closed: Decider.ignore,
      },
      evolve: emptyEvolve,
    })
    expect(PlainWithoutInitial.isTerminal).type.toBe<(state: OrderState) => boolean>()

    const InlineNonGuardWithInitial = Decider.make<OrderState, OrderCommand, OrderEvent>()({
      initialState: OrderState.Empty(),
      isTerminal: state => state._tag === 'Open' && state.items.length > 0,
      decide: {
        Empty: Decider.ignore,
        Open: Decider.ignore,
        Closed: Decider.ignore,
      },
      evolve: emptyEvolve,
    })
    expect(InlineNonGuardWithInitial.isTerminal).type.toBe<(state: OrderState) => boolean>()

    const InlineNonGuardWithoutInitial = Decider.make<OrderState, OrderCommand, OrderEvent>()({
      isTerminal: state => state._tag === 'Open' && state.items.length > 0,
      decide: {
        Empty: Decider.ignore,
        Open: Decider.ignore,
        Closed: Decider.ignore,
      },
      evolve: emptyEvolve,
    })
    expect(InlineNonGuardWithoutInitial.isTerminal).type.toBe<(state: OrderState) => boolean>()
  })

  it('requires D on Decider and InitializedDecider and preserves errors in generic helpers', () => {
    expect<
      // @ts-expect-error Generic type 'Decider<S, C, E, D>' requires 4 type argument(s)
      (d: Decider.Decider<OrderState, OrderCommand, OrderEvent>) => void
    >().type.toBeAssignableTo<unknown>()
    expect<
      // @ts-expect-error Generic type 'InitializedDecider<S, C, E, D, I>' requires between 4 and 5 type arguments
      (d: Decider.InitializedDecider<OrderState, OrderCommand, OrderEvent>) => void
    >().type.toBeAssignableTo<unknown>()

    const runStep = <
      S extends Decider.Tagged,
      C extends Decider.Tagged,
      E extends Decider.Tagged,
      D extends Decider.DecideTable<S, C, E>,
      K extends C,
      SS extends S,
    >(
      decider: Decider.Decider<S, C, E, D>,
      command: K,
      state: SS,
    ) => Effect.map(decider.decide(command, state), events => events.reduce(decider.evolve, state))

    expect(
      runStep(OrderDecider, OrderCommand.ApplyDiscount({ orderId: 'o1', percent: 10 }), emptyState),
    ).type.toBe<Effect.Effect<OrderState, OrderNotOpen>>()

    expect(
      runStep(OrderDecider, OrderCommand.ApplyDiscount({ orderId: 'o1', percent: 10 }), openState),
    ).type.toBe<Effect.Effect<OrderState, DiscountLimitExceeded>>()

    expect(
      runStep(OrderDecider, OrderCommand.OpenOrder({ orderId: 'o1' }), OrderDecider.initialState),
    ).type.toBe<Effect.Effect<OrderState>>()

    const inferred = inspectDecider(OrderDecider)
    expect(inferred).type.toBe<{
      readonly s: OrderState
      readonly c: OrderCommand
      readonly e: OrderEvent
    }>()
  })

  it('exposes Any, State, and Command helpers for generic code over any decider', () => {
    type OtherState = Data.TaggedEnum<{ Idle: {} }>
    type OtherCommand = Data.TaggedEnum<{ Ping: {} }>
    const OtherCommand = Data.taggedEnum<OtherCommand>()
    type OtherEvent = Data.TaggedEnum<{ Pong: {} }>

    const NoInitial = Decider.make<OtherState, OtherCommand, OtherEvent>()({
      decide: { Idle: Decider.ignore },
      evolve: { Idle: Decider.ignore },
    })

    const WithTerminal = Decider.make<OrderState, OrderCommand, OrderEvent>()({
      initialState: OrderState.Empty(),
      isTerminal: OrderState.$is('Closed'),
      decide: {
        Empty: Decider.ignore,
        Open: Decider.ignore,
        Closed: Decider.ignore,
      },
      evolve: emptyEvolve,
    })

    const Spread = { ...OrderDecider, name: 'order' }

    expect(OrderDecider).type.toBeAssignableTo<Decider.Any>()
    expect(NoInitial).type.toBeAssignableTo<Decider.Any>()
    expect(WithTerminal).type.toBeAssignableTo<Decider.Any>()
    expect(Spread).type.toBeAssignableTo<Decider.Any>()

    expect<Decider.State<typeof OrderDecider>>().type.toBe<OrderState>()
    expect<Decider.Command<typeof OrderDecider>>().type.toBe<OrderCommand>()
    expect<Decider.State<typeof NoInitial>>().type.toBe<OtherState>()
    expect<Decider.Command<typeof NoInitial>>().type.toBe<OtherCommand>()
    expect<Decider.State<typeof Spread>>().type.toBe<OrderState>()
    expect<Decider.Command<typeof Spread>>().type.toBe<OrderCommand>()

    type NotADecider = {
      readonly decide: typeof OrderDecider.decide
      readonly evolve: typeof OrderDecider.evolve
    }
    // @ts-expect-error Property '[TypeId]' is missing
    expect<Decider.State<NotADecider>>().type.toBe<OrderState>()
    // @ts-expect-error Property '[TypeId]' is missing
    expect<Decider.Command<NotADecider>>().type.toBe<OrderCommand>()
    expect<NotADecider>().type.not.toBeAssignableTo<Decider.Any>()

    expect(
      runAny(OrderDecider, OrderDecider.initialState, OrderCommand.OpenOrder({ orderId: 'o1' })),
    ).type.toBe<OrderState>()

    // @ts-expect-error Argument of type '{ readonly _tag: "Ping"; }' is not assignable
    runAny(OrderDecider, OrderDecider.initialState, OtherCommand.Ping())
  })

  it('supports whole-row Decider.ignore and rejects bare { _: Decider.ignore } and empty {} rows', () => {
    expect<Decider.Error<typeof OrderDecider, 'Closed', 'ApplyDiscount'>>().type.toBe<never>()
    expect<Decider.Event<typeof OrderDecider, 'Closed', 'OpenOrder'>>().type.toBe<never>()

    Decider.make<OrderState, OrderCommand, OrderEvent>()({
      initialState: OrderState.Empty(),
      evolve: emptyEvolve,
      decide: {
        Empty: Decider.ignore,
        Open: Decider.ignore,
        // @ts-expect-error is not assignable to type 'Row<
        Closed: { _: Decider.ignore },
      },
    })

    Decider.make<OrderState, OrderCommand, OrderEvent>()({
      initialState: OrderState.Empty(),
      decide: {
        Empty: Decider.ignore,
        Open: Decider.ignore,
        Closed: Decider.ignore,
      },
      evolve: {
        Empty: Decider.ignore,
        Open: Decider.ignore,
        // @ts-expect-error is not assignable to type 'Row<
        Closed: { _: Decider.ignore },
      },
    })

    Decider.make<OrderState, OrderCommand, OrderEvent>()({
      initialState: OrderState.Empty(),
      evolve: emptyEvolve,
      decide: {
        Empty: Decider.ignore,
        Open: Decider.ignore,
        // @ts-expect-error is not assignable to type 'Row<
        Closed: {},
      },
    })

    type ProtoState = Data.TaggedEnum<{ Idle: {} }>
    const ProtoState = Data.taggedEnum<ProtoState>()
    type ProtoCommand = Data.TaggedEnum<{
      toString: {}
      valueOf: {}
      constructor: {}
    }>
    const ProtoCommand = Data.taggedEnum<ProtoCommand>()
    type ProtoEvent = Data.TaggedEnum<{
      toString: {}
      valueOf: {}
      constructor: {}
    }>

    const ProtoDecider = Decider.make<ProtoState, ProtoCommand, ProtoEvent>()({
      initialState: ProtoState.Idle(),
      decide: { Idle: Decider.ignore },
      evolve: { Idle: Decider.ignore },
    })

    expect(ProtoDecider.decide(ProtoCommand.toString(), ProtoDecider.initialState)).type.toBe<
      Effect.Effect<ReadonlyArray<never>>
    >()
    expect(ProtoDecider.decide(ProtoCommand.valueOf(), ProtoDecider.initialState)).type.toBe<
      Effect.Effect<ReadonlyArray<never>>
    >()
    expect<Decider.Error<typeof ProtoDecider, 'Idle', 'toString'>>().type.toBe<never>()
    expect<Decider.Event<typeof ProtoDecider, 'Idle', 'toString'>>().type.toBe<never>()
  })
})
