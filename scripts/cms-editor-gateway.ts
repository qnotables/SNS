import { spawn } from 'node:child_process'
import { createServer, request as proxyRequest, type IncomingMessage, type ServerResponse } from 'node:http'
import { createConnection } from 'node:net'
import { resolve } from 'node:path'
import { authSecretForEnvironment } from '../lib/runtime-config'
import { createCmsEditorSession, cmsEditorSessionCookie, cmsEditorTicketParameter, verifyCmsEditorToken } from '../lib/cms-editor-token'

const projectRoot = process.cwd()
const gatewayHost = '127.0.0.1'
const gatewayPort = Number(process.env.CMS_EDITOR_PORT ?? 3030)
const dashboardPort = gatewayPort + 1
const secret = authSecretForEnvironment()
const dashboardCli = resolve(projectRoot, 'node_modules/v0-cms/bin/v0-cms.mjs')
const usedTickets = new Map<string, number>()
let shuttingDown = false

const dashboard = spawn(process.execPath, [dashboardCli, 'start', '--no-open', '--port', String(dashboardPort)], {
  cwd: projectRoot,
  env: {
    PATH: process.env.PATH ?? '',
    HOME: process.env.HOME ?? '',
    NODE_ENV: 'development',
    NEXT_TELEMETRY_DISABLED: '1',
  },
  stdio: 'inherit',
})

const gateway = createServer((request, response) => {
  void handleRequest(request, response).catch((error: unknown) => {
    console.error('CMS editor gateway request failed:', error instanceof Error ? error.name : 'unknown')
    if (!response.headersSent) send(response, 502, 'CMS editor is temporarily unavailable.')
    else response.destroy()
  })
})

dashboard.on('error', () => {
  console.error('CMS dashboard process could not start')
  process.exitCode = 1
  gateway.close()
})
dashboard.on('exit', (code) => {
  if (shuttingDown) return
  console.error('CMS dashboard process exited unexpectedly', { code })
  process.exitCode = code ?? 1
  gateway.close()
})

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)

void startGateway().catch((error: unknown) => {
  console.error('CMS editor gateway could not start:', error instanceof Error ? error.name : 'unknown')
  dashboard.kill('SIGTERM')
  process.exitCode = 1
})

async function startGateway() {
  await waitForDashboard()
  await new Promise<void>((resolveReady, reject) => {
    gateway.once('error', reject)
    gateway.listen(gatewayPort, gatewayHost, resolveReady)
  })
  console.log(`CMS editor access gateway listening on ${gatewayHost}:${gatewayPort}`)
}

function shutdown() {
  if (shuttingDown) return
  shuttingDown = true
  gateway.close()
  dashboard.kill('SIGTERM')
}

async function waitForDashboard() {
  const deadline = Date.now() + 30_000
  while (Date.now() < deadline) {
    if (dashboard.exitCode !== null) throw new Error('CMS dashboard exited before becoming ready.')
    try {
      await probeDashboard()
      return
    } catch {
      await new Promise((resolveRetry) => setTimeout(resolveRetry, 100))
    }
  }
  dashboard.kill('SIGTERM')
  throw new Error('CMS dashboard did not become ready.')
}

function probeDashboard() {
  return new Promise<void>((resolveProbe, rejectProbe) => {
    const socket = createConnection({ host: gatewayHost, port: dashboardPort })
    socket.once('connect', () => socket.end(resolveProbe))
    socket.once('error', rejectProbe)
  })
}

async function handleRequest(request: IncomingMessage, response: ServerResponse) {
  const url = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`)
  if (request.method === 'GET' && url.pathname === '/__health') {
    send(response, dashboard.exitCode === null ? 200 : 503, dashboard.exitCode === null ? 'ok' : 'unavailable')
    return
  }

  if (request.method === 'POST' && url.pathname === '/__sns/cms-access') {
    await redeemTicket(request, response)
    return
  }

  const sessionToken = cookieValue(request.headers.cookie, cmsEditorSessionCookie)
  const session = sessionToken ? verifyCmsEditorToken(sessionToken, secret, 'session') : null
  if (!session) {
    send(response, 401, 'Open the News editor from the authorized staff dashboard.')
    return
  }

  if (!['GET', 'HEAD'].includes(request.method ?? '')) {
    const origin = request.headers.origin
    const host = publicHost(request)
    if (!origin || !host || !sameOrigin(origin, host)) {
      send(response, 403, 'Cross-origin CMS edits are not allowed.')
      return
    }
  }

  proxyToDashboard(request, response)
}

async function redeemTicket(request: IncomingMessage, response: ServerResponse) {
  const contentType = request.headers['content-type'] ?? ''
  if (!contentType.toLowerCase().startsWith('application/x-www-form-urlencoded')) {
    send(response, 415, 'Unsupported CMS access request.')
    return
  }

  const body = await readLimitedBody(request, 8192)
  if (!body) {
    send(response, 413, 'CMS access request is too large.')
    return
  }

  const ticket = new URLSearchParams(body.toString('utf8')).get(cmsEditorTicketParameter)
  const claims = ticket ? verifyCmsEditorToken(ticket, secret, 'ticket') : null
  if (!claims?.nonce) {
    send(response, 403, 'CMS access ticket is invalid or expired.')
    return
  }

  pruneUsedTickets()
  if (usedTickets.has(claims.nonce)) {
    send(response, 403, 'CMS access ticket has already been used.')
    return
  }
  usedTickets.set(claims.nonce, claims.expiresAt)

  const session = createCmsEditorSession(claims, secret)
  response.writeHead(303, {
    'cache-control': 'no-store',
    'content-length': '0',
    'location': '/',
    'referrer-policy': 'no-referrer',
    'set-cookie': `${cmsEditorSessionCookie}=${session}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=900`,
    'x-content-type-options': 'nosniff',
  })
  response.end()
}

function pruneUsedTickets() {
  const now = Math.floor(Date.now() / 1000)
  for (const [nonce, expiresAt] of usedTickets) if (expiresAt <= now) usedTickets.delete(nonce)
}

function readLimitedBody(request: IncomingMessage, limit: number) {
  return new Promise<Buffer | null>((resolveBody, rejectBody) => {
    const chunks: Buffer[] = []
    let size = 0
    request.on('data', (chunk: Buffer | string) => {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      size += buffer.length
      if (size > limit) {
        resolveBody(null)
        request.destroy()
        return
      }
      chunks.push(buffer)
    })
    request.once('end', () => resolveBody(Buffer.concat(chunks)))
    request.once('error', rejectBody)
  })
}

function proxyToDashboard(request: IncomingMessage, response: ServerResponse) {
  const headers: Record<string, string | string[] | undefined> = { ...request.headers, host: publicHost(request) ?? request.headers.host }
  delete headers.connection
  delete headers['keep-alive']
  delete headers['proxy-authenticate']
  delete headers['proxy-authorization']
  delete headers.te
  delete headers.trailer
  delete headers.upgrade

  const upstream = proxyRequest({
    host: gatewayHost,
    port: dashboardPort,
    method: request.method,
    path: request.url,
    headers,
  }, (upstreamResponse) => {
    const responseHeaders = { ...upstreamResponse.headers, 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff' }
    response.writeHead(upstreamResponse.statusCode ?? 502, responseHeaders)
    upstreamResponse.pipe(response)
  })
  upstream.once('error', () => {
    if (!response.headersSent) send(response, 502, 'CMS editor is temporarily unavailable.')
    else response.destroy()
  })
  request.pipe(upstream)
}

function publicHost(request: IncomingMessage) {
  const forwarded = request.headers['x-forwarded-host']
  const value = Array.isArray(forwarded) ? forwarded[0] : forwarded ?? request.headers.host
  return value?.split(',')[0]?.trim() ?? null
}

function sameOrigin(origin: string, host: string) {
  try {
    const parsed = new URL(origin)
    return (parsed.protocol === 'https:' || parsed.protocol === 'http:') && parsed.host.toLowerCase() === host.toLowerCase()
  } catch {
    return false
  }
}

function cookieValue(header: string | undefined, name: string) {
  for (const part of (header ?? '').split(';')) {
    const separator = part.indexOf('=')
    if (separator < 0 || part.slice(0, separator).trim() !== name) continue
    return part.slice(separator + 1).trim()
  }
  return null
}

function send(response: ServerResponse, status: number, message: string) {
  response.writeHead(status, {
    'cache-control': 'no-store',
    'content-type': 'text/plain; charset=utf-8',
    'referrer-policy': 'no-referrer',
    'x-content-type-options': 'nosniff',
  })
  response.end(message)
}
