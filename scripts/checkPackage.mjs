import { execFile, execFileSync } from 'node:child_process'
import * as Fs from 'node:fs'
import { createRequire } from 'node:module'
import * as Os from 'node:os'
import * as Path from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

const root = Path.resolve(import.meta.dirname, '..')
const distIndex = Path.join(root, 'dist', 'index.js')

if (!Fs.existsSync(distIndex)) {
  console.error('dist/index.js is missing; run `npm run build` first.')
  process.exit(1)
}

const pkg = JSON.parse(Fs.readFileSync(Path.join(root, 'package.json'), 'utf8'))
const effectVersion = pkg.devDependencies.effect
const minTypescriptVersion = '5.7.3'
const publintBin = Path.join(root, 'node_modules', '.bin', 'publint')
const tscBin = Path.join(root, 'node_modules', '.bin', 'tsc')

execFileSync(publintBin, ['--strict'], { cwd: root, stdio: 'inherit' })

// `npm publish --dry-run` passes its dry-run setting to the npm commands below, which must really run.
const tempDir = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'effect-decider-pkg-'))

try {
  const packOutput = execFileSync(
    'npm',
    ['pack', '--dry-run=false', '--pack-destination', tempDir, '--json'],
    { cwd: root, encoding: 'utf8' },
  )
  const packInfo = JSON.parse(packOutput)
  const tarballPath = Path.join(tempDir, packInfo[0].filename)

  const consumerDir = Path.join(tempDir, 'consumer')
  Fs.mkdirSync(consumerDir)

  Fs.writeFileSync(
    Path.join(consumerDir, 'package.json'),
    JSON.stringify(
      {
        name: 'effect-decider-consumer',
        private: true,
        type: 'module',
      },
      null,
      2,
    ),
  )

  execFileSync(
    'npm',
    [
      'install',
      '--dry-run=false',
      '--no-audit',
      '--no-fund',
      '--prefer-offline',
      tarballPath,
      `effect@${effectVersion}`,
      `typescript@${minTypescriptVersion}`,
    ],
    {
      cwd: consumerDir,
      stdio: 'inherit',
    },
  )

  const consumerRequire = createRequire(Path.join(consumerDir, 'package.json'))
  const ts = consumerRequire('typescript')
  const declarations = Path.join(
    consumerDir,
    'node_modules',
    'effect-decider',
    'dist',
    'Decider.d.ts',
  )
  const program = ts.createProgram([declarations], {
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
  })
  const checker = program.getTypeChecker()
  const publicExports = checker.getExportsOfModule(
    checker.getSymbolAtLocation(program.getSourceFile(declarations)),
  )
  const undocumented = publicExports.filter(
    symbol => symbol.getDocumentationComment(checker).length === 0,
  )
  if (publicExports.length === 0 || undocumented.length > 0) {
    throw new Error(
      `Exports without documentation in dist/Decider.d.ts: ${undocumented.map(symbol => symbol.name).join(', ') || 'no exports found'}`,
    )
  }
  console.info(`Documentation found on all ${publicExports.length} exports.`)

  const runtimeScript = `import assert from 'node:assert/strict'
import * as Data from 'effect/Data'
import * as Effect from 'effect/Effect'
import { Decider } from 'effect-decider'
import * as DirectDecider from 'effect-decider/Decider'

assert.equal(Decider.make, DirectDecider.make)
assert.equal(Decider.ignore, DirectDecider.ignore)

const State = Data.taggedEnum()
const Command = Data.taggedEnum()
const Event = Data.taggedEnum()

const Door = Decider.make()({
  initialState: State.Closed(),
  decide: {
    Closed: {
      Open: ({ by }) => Effect.succeed([Event.Opened({ by })]),
      _: Decider.ignore,
    },
    Open: Decider.ignore,
  },
  evolve: {
    Closed: {
      Opened: ({ by }) => State.Open({ by }),
      _: Decider.ignore,
    },
    Open: Decider.ignore,
  },
})

const events = Effect.runSync(Door.decide(Command.Open({ by: 'alice' }), Door.initialState))
assert.deepEqual(events, [Event.Opened({ by: 'alice' })])
const next = events.reduce(Door.evolve, Door.initialState)
assert.deepEqual(next, State.Open({ by: 'alice' }))
`
  Fs.writeFileSync(Path.join(consumerDir, 'runtime.mjs'), runtimeScript)
  execFileSync(process.execPath, [Path.join(consumerDir, 'runtime.mjs')], {
    cwd: consumerDir,
    stdio: 'inherit',
  })

  const consumerTs = `import * as Data from 'effect/Data'
import * as Effect from 'effect/Effect'
import { Decider } from 'effect-decider'
import * as DirectDecider from 'effect-decider/Decider'

class AlreadyOpen extends Data.TaggedError('AlreadyOpen')<{ readonly by: string }> {}

type State = Data.TaggedEnum<{
  Closed: {}
  Open: { readonly by: string }
}>
const State = Data.taggedEnum<State>()

type Command = Data.TaggedEnum<{
  Open: { readonly by: string }
  Close: {}
}>
const Command = Data.taggedEnum<Command>()

type Event = Data.TaggedEnum<{
  Opened: { readonly by: string }
  Closed: {}
}>
const Event = Data.taggedEnum<Event>()

const Door = Decider.make<State, Command, Event>()({
  initialState: State.Closed(),
  isTerminal: state => state._tag === 'Open' && state.by === 'admin',
  decide: {
    Closed: {
      Open: ({ by }) => Effect.succeed([Event.Opened({ by })]),
      _: DirectDecider.ignore,
    },
    Open: {
      Open: ({ by }) => Effect.fail(new AlreadyOpen({ by })),
      Close: () => Effect.succeed([Event.Closed()]),
    },
  },
  evolve: {
    Closed: {
      Opened: ({ by }) => State.Open({ by }),
      _: Decider.ignore,
    },
    Open: {
      Closed: () => State.Closed(),
      _: Decider.ignore,
    },
  },
})

export const openEffect = Door.decide(Command.Open({ by: 'alice' }), Door.initialState)
export const isDoorTerminal: boolean = Door.isTerminal(Door.initialState)
export type DoorState = Decider.State<typeof Door>
export type DoorCommand = Decider.Command<typeof Door>
export type OpenError = Decider.Error<typeof Door, 'Open', 'Open'>
export type OpenEvent = DirectDecider.Event<typeof Door, 'Closed', 'Open'>

Decider.make<State, Command, Event>()({
  initialState: State.Closed(),
  decide: {
    // @ts-expect-error missing Close without _: Decider.ignore
    Closed: {
      Open: ({ by }) => Effect.succeed([Event.Opened({ by })]),
    },
    Open: Decider.ignore,
  },
  evolve: {
    Closed: Decider.ignore,
    Open: Decider.ignore,
  },
})
`
  Fs.writeFileSync(Path.join(consumerDir, 'consumer.ts'), consumerTs)

  const configs = [
    {
      name: 'nodenext',
      compilerOptions: {
        target: 'ES2022',
        lib: ['ES2023', 'DOM', 'DOM.Iterable'],
        module: 'NodeNext',
        moduleResolution: 'NodeNext',
        strict: true,
        exactOptionalPropertyTypes: true,
        noEmit: true,
        skipLibCheck: false,
        types: [],
      },
    },
    {
      name: 'nodenext-no-eopt',
      compilerOptions: {
        target: 'ES2022',
        lib: ['ES2023', 'DOM', 'DOM.Iterable'],
        module: 'NodeNext',
        moduleResolution: 'NodeNext',
        strict: true,
        exactOptionalPropertyTypes: false,
        noEmit: true,
        skipLibCheck: false,
        types: [],
      },
    },
    {
      name: 'bundler',
      compilerOptions: {
        target: 'ES2022',
        lib: ['ES2023', 'DOM', 'DOM.Iterable'],
        module: 'ESNext',
        moduleResolution: 'bundler',
        strict: true,
        exactOptionalPropertyTypes: true,
        noEmit: true,
        skipLibCheck: false,
        types: [],
      },
    },
    {
      name: 'bundler-no-eopt',
      compilerOptions: {
        target: 'ES2022',
        lib: ['ES2023', 'DOM', 'DOM.Iterable'],
        module: 'ESNext',
        moduleResolution: 'bundler',
        strict: true,
        exactOptionalPropertyTypes: false,
        noEmit: true,
        skipLibCheck: false,
        types: [],
      },
    },
  ]

  const minTscBin = Path.join(consumerDir, 'node_modules', '.bin', 'tsc')
  const compilers = [
    { label: `TS ${pkg.devDependencies.typescript}`, bin: tscBin },
    { label: `TS ${minTypescriptVersion}`, bin: minTscBin },
  ]

  const runs = configs.flatMap(config => {
    const configPath = Path.join(consumerDir, `tsconfig.${config.name}.json`)
    Fs.writeFileSync(
      configPath,
      JSON.stringify({ compilerOptions: config.compilerOptions, files: ['consumer.ts'] }, null, 2),
    )
    return compilers.map(async compiler => {
      try {
        await execFileAsync(compiler.bin, ['-p', configPath], { cwd: consumerDir })
      } catch (error) {
        const stdout =
          error instanceof Error && 'stdout' in error && typeof error.stdout === 'string'
            ? error.stdout
            : ''
        const stderr =
          error instanceof Error && 'stderr' in error && typeof error.stderr === 'string'
            ? error.stderr
            : ''
        const output = [stdout, stderr].filter(Boolean).join('\n').trim()
        throw new Error(
          `Consumer typecheck (${compiler.label}, ${config.name}, skipLibCheck: false) failed.${output ? `\n${output}` : ''}`,
          { cause: error },
        )
      }
      console.info(
        `Consumer typecheck (${compiler.label}, ${config.name}, skipLibCheck: false) passed.`,
      )
    })
  })

  const results = await Promise.allSettled(runs)
  const failures = results.filter(result => result.status === 'rejected')
  if (failures.length > 0) {
    for (const failure of failures) {
      console.error(failure.reason instanceof Error ? failure.reason.message : failure.reason)
    }
    process.exitCode = 1
  }
} finally {
  Fs.rmSync(tempDir, { recursive: true, force: true })
}
