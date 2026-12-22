import { deepEqual, equal, ok } from 'node:assert/strict'
import { test } from 'node:test'
import { Message, User } from '../src/models/index.js'
import { fixture } from '../test-support/fixture.js'

test('direct and group chat history, actions, and receipt access are scoped to each user', async (context) => {
  const { call } = await fixture(context)
  const account = async (name) => {
    const result = await call('/auth/register', { method: 'POST', body: { name, email: name + '@example.test', password: 'test-isolated-password' } })
    equal(result.status, 201)
    return result.json()
  }
  const [owner, reader, outsider] = await Promise.all(['owner', 'reader', 'outsider'].map(account))
  const api = (actor, path, method, body) => call(path, { token: actor.token, method, body })
  const json = async (...args) => {
    const response = await api(...args)
    ok(response.ok, args[1] + ' returned ' + response.status)
    return response.json()
  }

  const people = await json(owner, '/people?q=read')
  equal(people.length, 1)
  equal(people[0].name, 'reader')
  equal(people[0].online, false)

  const direct = await json(owner, '/conversations', 'POST', { members: [reader.user.id] })
  const duplicate = await json(reader, '/conversations', 'POST', { members: [owner.user.id] })
  equal(duplicate._id, direct._id)

  const path = '/conversations/' + direct._id
  const old = await json(owner, path + '/messages', 'POST', { body: 'Old history marker' })
  const reply = await json(owner, path + '/messages', 'POST', { body: 'Follow-up', replyTo: old._id })
  equal(reply.replyTo, old._id)

  const edited = await json(owner, path + '/messages/' + reply._id, 'PATCH', { body: 'Follow-up edited' })
  ok(edited.editedAt)
  const reacted = await json(reader, path + '/messages/' + old._id, 'PATCH', { emoji: '👍' })
  deepEqual(reacted.reactions['0'], [reader.user.id])
  const unreacted = await json(reader, path + '/messages/' + old._id, 'PATCH', { emoji: '👍' })
  deepEqual(unreacted.reactions['0'], [])
  const pinned = await json(reader, path + '/messages/' + old._id, 'PATCH', { pinned: true })
  equal(pinned.pinned, true)
  equal((await api(reader, path + '/messages/' + reply._id, 'PATCH', { remove: false })).status, 400)
  equal((await api(reader, path + '/messages/' + reply._id, 'PATCH', { remove: true })).status, 403)
  const removed = await json(owner, path + '/messages/' + reply._id, 'PATCH', { remove: true })
  ok(removed.deletedAt)

  equal((await json(reader, '/conversations/unread')).total, 1)
  equal((await api(reader, path + '/history', 'DELETE')).status, 204)
  equal((await json(reader, '/conversations/unread')).total, 0)
  equal((await json(reader, '/conversations')).length, 0)
  deepEqual((await json(reader, path + '/messages')).messages, [])
  deepEqual(await json(reader, path + '/search?q=history'), [])
  equal((await api(reader, path + '/read', 'PUT', { message: old._id })).status, 404)
  equal((await api(reader, path + '/forward', 'POST', { source: direct._id, message: old._id })).status, 400)
  equal((await api(outsider, path + '/history', 'DELETE')).status, 404)
  equal((await json(owner, path + '/messages')).messages[0]._id, old._id)

  const fresh = await json(owner, path + '/messages', 'POST', { body: 'New chat history' })
  equal((await json(reader, '/conversations'))[0].latest._id, fresh._id)
  deepEqual((await json(reader, path + '/messages')).messages.map((message) => message._id), [fresh._id])

  const group = await json(owner, '/conversations', 'POST', { title: 'Group proof', members: [reader.user.id] })
  const groupPath = '/conversations/' + group._id
  equal((await api(reader, groupPath + '/preferences', 'PATCH', { pinned: true, muted: true })).status, 204)
  equal((await json(reader, '/conversations?view=pinned')).length, 1)
  equal((await api(reader, groupPath + '/members', 'PATCH', { action: 'add', member: outsider.user.id })).status, 403)
  equal((await api(reader, groupPath + '/group', 'DELETE')).status, 403)
  equal((await api(owner, groupPath + '/members', 'PATCH', { action: 'promote', member: reader.user.id })).status, 204)
  equal((await api(reader, groupPath + '/members', 'PATCH', { action: 'add', member: outsider.user.id })).status, 204)
  equal((await json(outsider, groupPath)).members.length, 3)

  const forwarded = await json(owner, groupPath + '/forward', 'POST', { source: direct._id, message: fresh._id })
  equal(forwarded.forwarded, true)
  equal(forwarded.body, fresh.body)

  const message = await json(owner, groupPath + '/messages', 'POST', { body: 'Group receipt marker' })
  const receiptPath = groupPath + '/messages/' + message._id + '/receipts'
  const reads = await Promise.all([
    api(reader, groupPath + '/read', 'PUT', { message: message._id }),
    api(reader, groupPath + '/read', 'PUT', { message: message._id }),
    api(outsider, groupPath + '/read', 'PUT', { message: message._id }),
  ])
  ok(reads.every((response) => response.status === 204))
  const receipts = await json(owner, receiptPath)
  deepEqual(receipts.map(({ _id }) => _id).sort(), [reader.user.id, outsider.user.id].sort())
  ok(receipts.every(({ readAt }) => Date.parse(readAt) >= Date.parse(message.createdAt)))
  equal((await api(reader, receiptPath)).status, 404)
  equal((await json(reader, groupPath + '/messages')).messages.at(-1).readBy, undefined)
  equal((await json(reader, groupPath)).reads[outsider.user.id], undefined)

  equal((await api(outsider, groupPath + '/members', 'PATCH', { action: 'leave' })).status, 204)
  equal((await api(outsider, groupPath)).status, 404)
  equal((await api(reader, groupPath + '/group', 'DELETE')).status, 204)
  equal((await api(owner, groupPath + '/messages')).status, 404)
  ok(await Message.exists({ _id: message._id }))
  equal(await User.countDocuments(), 3)
})
