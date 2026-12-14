import 'server-only'

import { randomUUID } from 'node:crypto'
import { NextResponse } from 'next/server'
import { denied } from '@/lib/admin-response'
import { authorize } from '@/lib/authz'
import { getProductionGitHubToken } from '@/lib/github-connect'
import { recordAudit } from '@/lib/audit'
import { withinRateLimit } from '@/lib/rate-limit'
import { newsPrSubmissionSchema, serializeNewsMarkdown } from '@/lib/news-pr-content'

export const runtime = 'nodejs'

const repository = '/repos/qnotables/SNS'
const baseBranch = 'main'
const githubApi = 'https://api.github.com'
const maxRequestBytes = 350_000
const maxSubmissionsPerHour = 5

class GitHubApiError extends Error {
  constructor(readonly status: number) {
    super('GitHub API request failed.')
  }
}

function isSameOrigin(request: Request) {
  const origin = request.headers.get('origin')
  if (!origin) return false
  try {
    return new URL(origin).origin === new URL(request.url).origin
  } catch {
    return false
  }
}

async function githubRequest(path: string, token: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers)
  headers.set('Accept', 'application/vnd.github+json')
  headers.set('Authorization', `Bearer ${token}`)
  headers.set('X-GitHub-Api-Version', '2022-11-28')
  headers.set('User-Agent', 'ShepherdsNotSheep-Production-CMS')
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
  return fetch(`${githubApi}${repository}${path}`, { ...init, headers, cache: 'no-store' })
}

async function githubJson<T>(response: Response): Promise<T> {
  if (!response.ok) throw new GitHubApiError(response.status)
  return response.json() as Promise<T>
}

async function readJsonBody(request: Request) {
  const contentLength = Number(request.headers.get('content-length') ?? 0)
  if (Number.isFinite(contentLength) && contentLength > maxRequestBytes) return null
  const raw = await request.text()
  if (new TextEncoder().encode(raw).byteLength > maxRequestBytes) return null
  try {
    const body: unknown = JSON.parse(raw)
    return body && typeof body === 'object' && !Array.isArray(body) ? body : null
  } catch {
    return null
  }
}

function encodeGitHubPath(path: string) {
  return path.split('/').map(encodeURIComponent).join('/')
}

export async function POST(request: Request) {
  if (process.env.VERCEL_ENV !== 'production') return new NextResponse(null, { status: 404 })

  const authorization = await authorize('news:manage')
  if ('status' in authorization) return denied(authorization.status)
  if (!isSameOrigin(request)) return NextResponse.json({ error: 'Request origin could not be verified.' }, { status: 403 })

  const rawBody = await readJsonBody(request)
  if (!rawBody) return NextResponse.json({ error: 'Request body is invalid or too large.' }, { status: 400 })
  const parsed = newsPrSubmissionSchema.safeParse(rawBody)
  if (!parsed.success) return NextResponse.json({ error: 'Check the post fields, links, slug, and Markdown body.' }, { status: 400 })
  const submission = parsed.data

  if (!(await withinRateLimit(`news-pr:${authorization.staff.userId}`, maxSubmissionsPerHour, 3600, 'closed'))) {
    return NextResponse.json({ error: 'The Blog Editor limit was reached or is unavailable. Try again later.' }, { status: 429 })
  }

  let token: string
  try {
    token = await getProductionGitHubToken()
  } catch (error) {
    console.error('Production CMS GitHub token unavailable:', error instanceof Error ? error.name : 'unknown')
    return NextResponse.json({ error: 'GitHub publishing is not available. Contact an administrator.' }, { status: 503 })
  }

  const filePath = `.v0-cms/news/${submission.slug}.md`
  const encodedFilePath = encodeGitHubPath(filePath)
  const branchName = `cms/news/${submission.slug}-${randomUUID().replaceAll('-', '').slice(0, 10)}`
  const encodedBranchRef = `heads/${encodeGitHubPath(branchName)}`
  const markdown = serializeNewsMarkdown(submission.content, submission.body)
  let branchCreated = false
  let pullRequestCreated = false
  let stage = 'read-main'

  try {
    const mainResponse = await githubRequest(`/git/ref/heads/${baseBranch}`, token)
    const mainRef = await githubJson<{ object?: { sha?: string } }>(mainResponse)
    const baseSha = mainRef.object?.sha
    if (!baseSha) throw new Error('The GitHub main branch SHA was missing.')

    const deployedSha = process.env.VERCEL_GIT_COMMIT_SHA
    if (deployedSha && deployedSha !== baseSha) {
      return NextResponse.json({ error: 'Production is behind the repository. Wait for the latest deployment before submitting this post.' }, { status: 409 })
    }

    stage = 'check-content-file'
    const fileResponse = await githubRequest(`/contents/${encodedFilePath}?ref=${encodeURIComponent(baseSha)}`, token)
    let existingFileSha: string | undefined
    if (fileResponse.status === 200) {
      const existingFile = await githubJson<{ sha?: string }>(fileResponse)
      existingFileSha = existingFile.sha
      if (!existingFileSha) throw new Error('The existing News file did not include a GitHub SHA.')
    } else if (fileResponse.status !== 404) {
      throw new GitHubApiError(fileResponse.status)
    }

    if (submission.mode === 'create' && existingFileSha) {
      return NextResponse.json({ error: 'A post with this slug already exists. Refresh the page and choose a different slug.' }, { status: 409 })
    }
    if (submission.mode === 'update' && !existingFileSha) {
      return NextResponse.json({ error: 'That post no longer exists on main. Refresh the News list before editing.' }, { status: 404 })
    }

    await recordAudit(authorization.staff, {
      action: 'news.pr.requested',
      targetType: 'news_entry',
      targetId: submission.slug,
      metadata: { operation: submission.mode },
    })

    stage = 'create-branch'
    const branchResponse = await githubRequest('/git/refs', token, {
      method: 'POST',
      body: JSON.stringify({ ref: `refs/heads/${branchName}`, sha: baseSha }),
    })
    if (!branchResponse.ok) throw new GitHubApiError(branchResponse.status)
    branchCreated = true

    stage = 'commit-content'
    const commitResponse = await githubRequest(`/contents/${encodedFilePath}`, token, {
      method: 'PUT',
      body: JSON.stringify({
        message: `news(${submission.mode}): ${submission.slug}`,
        content: Buffer.from(markdown, 'utf8').toString('base64'),
        branch: branchName,
        ...(existingFileSha ? { sha: existingFileSha } : {}),
      }),
    })
    if (!commitResponse.ok) throw new GitHubApiError(commitResponse.status)

    stage = 'create-pull-request'
    const pullRequestResponse = await githubRequest('/pulls', token, {
      method: 'POST',
      body: JSON.stringify({
        title: `News: ${submission.content.title}`,
        head: `qnotables:${branchName}`,
        base: baseBranch,
        body: `This pull request proposes a ${submission.mode === 'create' ? 'new' : 'revised'} News & Updates entry in ".v0-cms/news/${submission.slug}.md". Merge to publish the validated editorial change.`,
      }),
    })
    if (!pullRequestResponse.ok) throw new GitHubApiError(pullRequestResponse.status)
    pullRequestCreated = true
    const pullRequest = await githubJson<{ number?: number; html_url?: string }>(pullRequestResponse)
    if (!pullRequest.number || !pullRequest.html_url?.startsWith('https://github.com/qnotables/SNS/pull/')) {
      throw new Error('GitHub returned an unexpected pull request response.')
    }

    try {
      await recordAudit(authorization.staff, {
        action: 'news.pr.created',
        targetType: 'news_entry',
        targetId: submission.slug,
        metadata: { operation: submission.mode, pullRequestNumber: pullRequest.number, branch: branchName },
      })
    } catch (error) {
      console.error('Production News PR audit completion failed:', error instanceof Error ? error.name : 'unknown')
    }

    return NextResponse.json({ ok: true, pullRequestNumber: pullRequest.number, pullRequestUrl: pullRequest.html_url })
  } catch (error) {
    if (branchCreated && !pullRequestCreated) {
      try {
        const cleanup = await githubRequest(`/git/refs/${encodedBranchRef}`, token, { method: 'DELETE' })
        if (!cleanup.ok && cleanup.status !== 404) console.error('Production News branch cleanup failed:', { status: cleanup.status })
      } catch {
        console.error('Production News branch cleanup failed.')
      }
    }
    console.error('Production News PR workflow failed:', {
      stage,
      status: error instanceof GitHubApiError ? error.status : undefined,
      name: error instanceof Error ? error.name : 'unknown',
    })
    return NextResponse.json({ error: 'The pull request could not be created. No production content was published.' }, { status: 502 })
  }
}
