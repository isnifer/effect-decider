import { execFileSync } from 'node:child_process'
import * as Fs from 'node:fs'
import * as Os from 'node:os'
import * as Path from 'node:path'

const root = Path.resolve(import.meta.dirname, '..')
const readme = Fs.readFileSync(Path.join(root, 'README.md'), 'utf8')

const blocks = [...readme.matchAll(/```(?:ts|typescript)\n([\s\S]*?)```/g)].map(match => match[1])

if (blocks.length === 0) {
  console.error('No TypeScript code blocks found in README.md')
  process.exit(1)
}

const tempDir = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'effect-decider-readme-'))

try {
  Fs.symlinkSync(Path.join(root, 'node_modules'), Path.join(tempDir, 'node_modules'), 'dir')
  Fs.writeFileSync(Path.join(tempDir, 'package.json'), JSON.stringify({ type: 'module' }))

  const files = blocks.map((code, index) => {
    const fileName = `block-${index}.ts`
    Fs.writeFileSync(Path.join(tempDir, fileName), code)
    return fileName
  })

  const tsconfig = {
    compilerOptions: {
      target: 'ES2022',
      lib: ['ES2023'],
      module: 'NodeNext',
      moduleResolution: 'NodeNext',
      moduleDetection: 'force',
      verbatimModuleSyntax: true,
      rewriteRelativeImportExtensions: true,
      noEmit: true,
      skipLibCheck: true,
      strict: true,
      exactOptionalPropertyTypes: true,
      types: [],
      paths: {
        'effect-decider': [Path.join(root, 'src', 'index.ts')],
        'effect-decider/Decider': [Path.join(root, 'src', 'Decider.ts')],
      },
    },
    files,
  }

  const tsconfigPath = Path.join(tempDir, 'tsconfig.json')
  Fs.writeFileSync(tsconfigPath, JSON.stringify(tsconfig, null, 2))

  const tscBin = Path.join(root, 'node_modules', '.bin', 'tsc')
  execFileSync(tscBin, ['-p', tsconfigPath], { cwd: tempDir, stdio: 'inherit' })
  console.info(`Compiled ${blocks.length} README TypeScript block(s) successfully.`)
} finally {
  Fs.rmSync(tempDir, { recursive: true, force: true })
}
