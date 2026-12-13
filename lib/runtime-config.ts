export type RuntimeEnvironment = {
  [key: string]: string | undefined
  VERCEL_ENV?: string
  SNS_DATABASE_URL?: string
  SNS_MIGRATION_DATABASE_URL?: string
  DATABASE_URL?: string
  SNS_AUTH_SECRET?: string
  BETTER_AUTH_SECRET?: string
}

function deploymentKind(env: RuntimeEnvironment) {
  if (!env.VERCEL_ENV) return 'non-production'
  if (env.VERCEL_ENV === 'production') return 'production'
  if (env.VERCEL_ENV === 'preview' || env.VERCEL_ENV === 'development') return 'non-production'
  throw new Error('Unsupported VERCEL_ENV; refusing to select database credentials.')
}

function requiredValue(name: string, value: string | undefined, deployment: string) {
  if (!value?.trim()) throw new Error(`${name} is required for the ${deployment} environment.`)
  return value
}

export function databaseUrlForEnvironment(env: RuntimeEnvironment = process.env) {
  const deployment = deploymentKind(env)
  if (deployment === 'production') {
    const productionAppUrl = env.SNS_DATABASE_URL
    return productionAppUrl
      ? requiredValue('SNS_DATABASE_URL', productionAppUrl, 'production')
      : requiredValue('DATABASE_URL', env.DATABASE_URL, 'production')
  }
  return requiredValue('SNS_DATABASE_URL', env.SNS_DATABASE_URL, 'non-production')
}

export function authSecretForEnvironment(env: RuntimeEnvironment = process.env) {
  const deployment = deploymentKind(env)
  return deployment === 'production'
    ? requiredValue('BETTER_AUTH_SECRET', env.BETTER_AUTH_SECRET, 'production')
    : requiredValue('SNS_AUTH_SECRET', env.SNS_AUTH_SECRET, 'non-production')
}
