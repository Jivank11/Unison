import { deepEqual, equal, ok } from 'node:assert/strict'
import { test } from 'node:test'
import { Channel, Conversation, Invitation, Message, Team } from '../src/models/index.js'
import { backfillGeneralChannels } from '../src/services/channels.js'
import { purgeDeletedTeams } from '../src/services/team-deletion.js'
import { fixture } from '../test-support/fixture.js'

const password = 'teams-isolated-password'

test('teams, roles, invitations, General protection, unread split, backfill, and deletion sweep', async (context) => {
  const { call } = await fixture(context)
  async function register(name) {
    const response = await call('/auth/register', { method: 'POST', body: {
      name, email: name.toLowerCase() + '@example.test', password,
    } })
    equal(response.status, 201)
    const { user, token } = await response.json()
    return { id: user.id, request: (path, method, body) => call(path, { token, method, body }) }
  }
  const [alex, blake, casey] = await Promise.all(['Alex', 'Blake', 'Casey'].map(register))

  const created = await alex.request('/teams', 'POST', { name: 'Design', description: 'Product team', members: [alex.id] })
  equal(created.status, 201)
  const team = await created.json()
  const path = '/teams/' + team._id
  deepEqual(team.members.map(({ role }) => role), ['owner'])

  equal((await alex.request(path + '/invitations', 'POST', { user: blake.id })).status, 201)
  const [invite] = await blake.request('/invitations').then((response) => response.json())
  equal((await casey.request('/invitations/' + invite._id, 'PUT', { status: 'accepted' })).status, 404)
  equal((await blake.request('/invitations/' + invite._id, 'PUT', { status: 'accepted' })).status, 204)
  equal((await blake.request(path + '/channels', 'POST', { name: 'Forbidden' })).status, 403)
  equal((await alex.request(path + '/channels', 'POST', { name: 'General' })).status, 409)

  const priv = await alex.request(path + '/channels', 'POST', { name: 'Leadership', private: true })
  equal(priv.status, 201)
  const privateChannel = await priv.json()
  const visible = await alex.request(path).then((response) => response.json())
  const general = visible.channels.find((item) => item.name === 'General')
  const privateRoom = visible.channels.find((item) => item._id === privateChannel._id).conversation
  equal(visible.channels[0]._id, general._id)
  equal((await alex.request(path + '/channels/' + general._id, 'DELETE')).status, 409)
  equal((await blake.request('/conversations/' + privateRoom + '/messages')).status, 404)

  const sent = await alex.request('/conversations/' + general.conversation + '/messages', 'POST', { body: 'Welcome to General' })
  equal(sent.status, 201)
  deepEqual(await blake.request('/conversations/unread').then((response) => response.json()), { total: 1, chat: 0, teams: 1 })
  const generalDetail = await blake.request('/conversations/' + general.conversation).then((response) => response.json())
  equal(generalDetail.team.name, 'Design')
  equal(generalDetail.private, false)
  const privateDetail = await alex.request('/conversations/' + privateRoom).then((response) => response.json())
  equal(privateDetail.private, true)
  equal(privateDetail.members.length, 1)

  equal((await alex.request(path + '/members/' + blake.id, 'PUT', { role: 'admin' })).status, 204)
  equal((await blake.request(path + '/channels', 'POST', { name: 'No admin create' })).status, 403)
  equal((await alex.request(path + '/members/' + blake.id, 'DELETE')).status, 204)
  equal((await blake.request('/conversations/' + general.conversation + '/messages')).status, 404)
  equal((await blake.request('/conversations/unread').then((response) => response.json())).total, 0)

  // Add members idempotently and verify backfill + soft-delete + 60s purge
  for (let attempt = 0; attempt < 2; attempt++) {
    const added = await alex.request(path + '/members', 'POST', { members: [casey.id] })
    equal(added.status, 200)
    equal((await added.json()).members.length, 2)
  }
  equal((await alex.request(path, 'PATCH', { name: 'Platform', description: 'Updated' })).status, 200)
  equal((await casey.request(path + '/membership', 'DELETE')).status, 204)
  equal((await casey.request(path)).status, 404)
  equal((await alex.request(path + '/membership', 'DELETE')).status, 403)
  equal((await alex.request(path + '/invitations', 'POST', { user: blake.id })).status, 201)

  const legacy = await Team.create({ name: 'Legacy', owner: alex.id, members: [{ user: alex.id, role: 'owner' }] })
  await backfillGeneralChannels()
  const legacyGeneral = await Channel.findOne({ team: legacy._id, name: 'General' })
  ok(legacyGeneral)
  ok(await Conversation.exists({ channel: legacyGeneral._id }))

  equal((await alex.request(path, 'DELETE')).status, 204)
  equal((await alex.request(path)).status, 404)
  equal((await blake.request('/invitations').then((response) => response.json())).length, 0)
  await purgeDeletedTeams(Date.now() + 61_000)
  equal(await Team.exists({ _id: team._id }), null)
  equal(await Channel.exists({ team: team._id }), null)
  equal(await Invitation.exists({ team: team._id }), null)
  equal(await Conversation.exists({ _id: general.conversation }), null)
  equal(await Message.exists({ conversation: general.conversation }), null)
  ok(await Team.exists({ _id: legacy._id }))
})
