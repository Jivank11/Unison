import { equal, ok } from 'node:assert/strict'
import { test } from 'node:test'
import { Notification } from '../src/models/index.js'
import { purgeDeletedTeams } from '../src/services/team-deletion.js'
import { fixture } from '../test-support/fixture.js'

const password = 'activity-search-password'

test('activity inbox, mentions with @all permissions/cooldown, read auto-clear, and global search', async (context) => {
  const { call } = await fixture(context)
  async function register(name) {
    const response = await call('/auth/register', {
      method: 'POST',
      body: { name, email: name.toLowerCase() + '@example.test', password },
    })
    equal(response.status, 201)
    const { user, token } = await response.json()
    return { id: user.id, token, request: (path, method, body) => call(path, { token, method, body }) }
  }
  const [alex, blake, casey] = await Promise.all(['Alex', 'Blake', 'Casey'].map(register))

  const team = await alex.request('/teams', 'POST', { name: 'Ops', members: [blake.id] }).then((r) => r.json())
  const detail = await alex.request('/teams/' + team._id).then((r) => r.json())
  const general = detail.channels.find((item) => item.name === 'General').conversation

  // Inviting Casey creates a team activity notification
  equal((await alex.request('/teams/' + team._id + '/invitations', 'POST', { user: casey.id })).status, 201)
  const caseyActivity = await casey.request('/activity').then((r) => r.json())
  equal(caseyActivity.unread, 1)
  equal(caseyActivity.items[0].kind, 'team')
  equal((await casey.request('/activity/read-all', 'PUT')).status, 204)
  equal((await casey.request('/activity/unread').then((r) => r.json())).unread, 0)

  // Non-member mention rejected (400); non-manager @all rejected (403)
  equal((await alex.request('/conversations/' + general + '/messages', 'POST', { body: 'Ping @{' + casey.id + '}' })).status, 400)
  equal((await blake.request('/conversations/' + general + '/messages', 'POST', { body: 'Hi @{all}' })).status, 403)

  // Owner @all succeeds once, hits 60s cooldown on immediate repeat (429), and notifies Blake
  const first = await alex.request('/conversations/' + general + '/messages', 'POST', { body: 'Standup @{all} for deploy' })
  equal(first.status, 201)
  const msg = await first.json()
  equal(msg.mentionsAll, true)
  equal((await alex.request('/conversations/' + general + '/messages', 'POST', { body: 'Again @{all}' })).status, 429)

  const blakeActivity = await blake.request('/activity').then((r) => r.json())
  equal(blakeActivity.unread, 1)
  equal(blakeActivity.items[0].kind, 'mention')

  // Reading the conversation auto-clears the message notification
  equal((await blake.request('/conversations/' + general + '/read', 'PUT', { message: msg._id })).status, 204)
  equal((await blake.request('/activity/unread').then((r) => r.json())).unread, 0)

  // Global /search finds conversation, message, and respects membership
  const search = await blake.request('/search?q=deploy').then((r) => r.json())
  equal(search.messages.length, 1)
  const caseySearch = await casey.request('/search?q=deploy').then((r) => r.json())
  equal(caseySearch.messages.length, 0)

  // Direct mention creates mention notice and edit cannot introduce outsider mention
  const dmMsg = await alex.request('/conversations/' + general + '/messages', 'POST', { body: 'Check @{' + blake.id + '}' }).then((r) => r.json())
  equal((await alex.request('/conversations/' + general + '/messages/' + dmMsg._id, 'PATCH', { body: 'Check @{' + casey.id + '}' })).status, 400)
  ok(await Notification.exists({ user: blake.id, kind: 'mention', dedupe: 'chat:' + dmMsg._id + ':' + blake.id }))

  // Deleting team purges invitation notification after the grace window
  equal((await alex.request('/teams/' + team._id, 'DELETE')).status, 204)
  ok(await Notification.exists({ target: '/teams?invitation=' + team._id }))
  await purgeDeletedTeams(Date.now() + 61_000)
  equal(await Notification.exists({ target: '/teams?invitation=' + team._id }), null)
})
