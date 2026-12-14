import 'server-only'

import { getToken } from '@vercel/connect'

const githubConnectorUid = 'github/sns-production-cms-prs'
const githubWriteScopes = ['contents:write', 'pull_requests:write']

export async function getProductionGitHubToken() {
  if (process.env.VERCEL_ENV !== 'production') {
    throw new Error('The production GitHub connector is unavailable outside Production.')
  }

  return getToken(githubConnectorUid, {
    subject: { type: 'app' },
    scopes: githubWriteScopes,
  })
}
