import { test } from 'node:test'
import { deepEqual, equal, rejects } from 'node:assert/strict'
import { createMailer } from '../src/services/mail.js'

test('HTTPS mail transport sends reset messages without exposing reset tokens in request URLs', async () => {
  const sent = []
  const mail = createMailer({
    resendKey: 'test-key',
    from: 'Unison <unison@example.test>',
    clientOrigin: 'https://unison.example.test',
    production: true,
    fetcher: async (url, options) => {
      sent.push({ url, authorization: options.headers.Authorization, body: JSON.parse(options.body) })
      return new Response(null, { status: 200 })
    },
  })
  await mail.reset('person@example.test', 'one-time-token')
  equal(sent[0].url, 'https://api.resend.com/emails')
  equal(sent[0].authorization, 'Bearer test-key')
  deepEqual(sent[0].body.to, ['person@example.test'])
  equal(sent[0].body.from, 'Unison <unison@example.test>')
  equal(sent[0].body.text.split('\n').at(-1), 'https://unison.example.test/reset#token=one-time-token')
})

test('HTTPS transport reports only the provider status on failure', async () => {
  const mail = createMailer({
    resendKey: 'test-key',
    from: 'unison@example.test',
    clientOrigin: 'https://unison.example.test',
    fetcher: async () => new Response('provider response may contain private information', { status: 429 }),
  })
  await rejects(mail.reset('person@example.test', 'token'), { code: 'MAIL_HTTP_429' })
})
