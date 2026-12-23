import { deepEqual, equal, ok } from 'node:assert/strict'
import { test } from 'node:test'
import { Conversation, Message } from '../src/models/index.js'
import { purgeDeletedTeams } from '../src/services/team-deletion.js'
import { fixture } from '../test-support/fixture.js'

test('independent channels isolate membership, messaging, receipts, and deletion from teams', async (context) => {
  const { call } = await fixture(context)
  async function register(name) {
    const response = await call('/auth/register', { method: 'POST', body: {
      name, email: name.toLowerCase() + '@example.test', password: 'independent-channels-test',
    } })
    equal(response.status, 201)
    const { user, token } = await response.json()
    return { id: user.id, request: (path, method, body) => call(path, { token, method, body }) }
  }
  const [alex, blake, casey, outsider] = await Promise.all(['Alex', 'Blake', 'Casey', 'Drew'].map(register))

  const team = await alex.request('/teams', 'POST', { name: 'Engineering' }).then((response) => response.json())
  const otherTeam = await blake.request('/teams', 'POST', { name: 'Support' }).then((response) => response.json())
  const teamPath = '/teams/' + team._id
  equal((await alex.request(teamPath + '/channels', 'POST', { name: 'Team only', private: true })).status, 201)
  const { channels } = await alex.request(teamPath).then((response) => response.json())
  const privateChat = '/conversations/' + channels.find((channel) => channel.private).conversation
  const direct = await alex.request('/conversations', 'POST', { members: [casey.id] }).then((response) => response.json())

  const created = await alex.request('/channels', 'POST', {
    title: 'Project Help',
    description: 'Cross-team collaboration',
    members: [blake.id, blake.id],
  })
  equal(created.status, 201)
  const channel = await created.json()
  equal(channel.role, 'owner')
  equal(channel.memberCount, 2)
  const path = '/channels/' + channel._id
  const chat = '/conversations/' + channel._id

  equal((await outsider.request(chat)).status, 404)
  equal((await blake.request(path, 'PATCH', { title: 'Forbidden' })).status, 403)
  equal((await blake.request(path + '/members', 'POST', { members: [outsider.id] })).status, 403)
  equal((await blake.request(path, 'DELETE')).status, 403)
  equal((await alex.request(path + '/membership', 'DELETE')).status, 403)
  equal((await alex.request(path, 'PATCH', { title: 'Project Sync' })).status, 200)
  equal((await alex.request(path + '/members', 'POST', { members: [casey.id] }).then((response) => response.json())).memberCount, 3)
  deepEqual((await blake.request('/teams').then((response) => response.json())).map(({ _id }) => _id), [otherTeam._id])
  deepEqual(await casey.request('/teams').then((response) => response.json()), [])
  equal((await blake.request(teamPath)).status, 404)
  equal((await casey.request(privateChat)).status, 404)
  equal((await casey.request(path).then((response) => response.json())).members.length, 3)

  const sent = await alex.request(chat + '/messages', 'POST', { body: 'Hello channel' })
  equal(sent.status, 201)
  const message = await sent.json()
  equal((await blake.request('/channels').then((response) => response.json()))[0].unread, 1)
  deepEqual(await blake.request('/conversations/unread').then((response) => response.json()), { total: 1, chat: 0, teams: 1 })
  equal((await blake.request(chat + '/read', 'PUT', { message: message._id })).status, 204)
  equal((await blake.request('/channels').then((response) => response.json()))[0].unread, 0)
  equal((await alex.request(chat + '/messages/' + message._id + '/receipts').then((response) => response.json()))[0]._id, blake.id)
  equal((await blake.request(chat + '/messages', 'POST', { body: 'Reply', replyTo: message._id })).status, 201)
  equal((await blake.request(chat + '/messages/' + message._id, 'PATCH', { emoji: '👍' })).status, 200)

  equal((await alex.request(path + '/members/' + blake.id, 'DELETE')).status, 204)
  equal((await blake.request(chat)).status, 404)
  equal((await casey.request(path + '/membership', 'DELETE')).status, 204)
  equal((await casey.request(chat)).status, 404)
  equal((await alex.request(path, 'DELETE')).status, 204)
  equal((await alex.request(chat)).status, 404)
  await purgeDeletedTeams(Date.now() + 61_000)
  equal(await Conversation.exists({ _id: channel._id }), null)
  equal(await Message.exists({ conversation: channel._id }), null)
  ok(await Conversation.exists({ _id: direct._id }))
  equal((await alex.request(teamPath)).status, 200)
})
