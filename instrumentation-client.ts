import { initBotId } from 'botid/client/core'

// Every route that calls checkBotId() on the server must be listed here, or real
// visitors would be treated as bots. BotID runs invisibly, with no CAPTCHA, so it adds
// no barrier for people using screen readers or other assistive technology.
initBotId({
  protect: [
    { path: '/api/inquiries', method: 'POST' },
    { path: '/donate', method: 'POST' },
    { path: '/api/auth/sign-in/email', method: 'POST' },
    { path: '/api/auth/sign-up/email', method: 'POST' },
    { path: '/api/staff/*', method: 'POST' },
  ],
})
