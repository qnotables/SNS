import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { assertProductionMigrationApproval, parsePendingMigrations } from './production-migration-approval'

const projectDirectory = process.cwd()

function runMigrationCommand(args: string[], label: string) {
  const result = spawnSync('pnpm', ['db:migrate', ...args], {
    cwd: projectDirectory,
    env: process.env,
    encoding: 'utf8',
  })
  if (result.stdout) process.stdout.write(result.stdout)
  if (result.stderr) process.stderr.write(result.stderr)
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`${label} failed with exit status ${result.status ?? 'unknown'}.`)
  return result.stdout ?? ''
}

function runNextBuild() {
  const nextCli = resolve(projectDirectory, 'node_modules', 'next', 'dist', 'bin', 'next')
  const result = spawnSync(process.execPath, [nextCli, 'build'], {
    cwd: projectDirectory,
    env: process.env,
    stdio: 'inherit',
  })
  if (result.error) throw result.error
  if (result.status !== 0) process.exitCode = result.status ?? 1
}

function runProductionMigrationsBeforeBuild() {
  if (process.env.VERCEL_ENV !== 'production') return
  if (process.env.VERCEL_GIT_COMMIT_REF !== 'main') {
    throw new Error('The production migration runner is restricted to Vercel deployments of the main branch.')
  }

  const preflightOutput = runMigrationCommand(['--production', '--dry-run'], 'Production migration preflight')
  const pending = parsePendingMigrations(preflightOutput)
  if (!pending.length) {
    console.log('Production migration preflight found no pending migrations.')
    return
  }

  assertProductionMigrationApproval(pending, process.env.PRODUCTION_MIGRATION_APPROVAL)
  runMigrationCommand(['--production'], 'Production migration apply')

  const verificationOutput = runMigrationCommand(['--production', '--dry-run'], 'Post-migration verification')
  const remaining = parsePendingMigrations(verificationOutput)
  if (remaining.length) {
    throw new Error(`Production migrations remain pending after apply: ${remaining.join(', ')}.`)
  }
}

try {
  runProductionMigrationsBeforeBuild()
  runNextBuild()
} catch (error) {
  console.error('Vercel build failed:', error instanceof Error ? error.message : error)
  process.exitCode = 1
}
