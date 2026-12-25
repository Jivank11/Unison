import { equal, ok } from 'node:assert/strict'
import { test } from 'node:test'
import { Message, User } from '../src/models/index.js'
import { fixture } from '../test-support/fixture.js'

const password = 'admin-org-password'

test('admin controls, reports moderation, organization departments, and user profile settings', async (context) => {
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

  // Non-admins blocked from admin and organization APIs
  equal((await alex.request('/admin')).status, 403)
  equal((await alex.request('/admin/organization')).status, 403)

  // Profile fields (sound, onboarded, statusMessage) persist cleanly
  const updated = await blake.request('/auth/me', 'PATCH', { sound: 'soft', onboarded: true, statusMessage: 'Heads down' })
  equal(updated.status, 200)
  const profile = await updated.json()
  equal(profile.sound, 'soft')
  equal(profile.onboarded, true)
  equal(profile.statusMessage, 'Heads down')

  // Promote Alex to admin directly in DB
  await User.updateOne({ _id: alex.id }, { role: 'admin' })
  const stats = await alex.request('/admin').then((r) => r.json())
  equal(stats.users, 3)

  // Create team + message with mention, report from Blake, outsider blocked (404)
  const team = await alex.request('/teams', 'POST', { name: 'Platform', members: [blake.id] }).then((r) => r.json())
  const detail = await alex.request('/teams/' + team._id).then((r) => r.json())
  const general = detail.channels.find((c) => c.name === 'General')
  const custom = await alex.request('/teams/' + team._id + '/channels', 'POST', { name: 'Alerts' }).then((r) => r.json())
  const msg = await alex.request('/conversations/' + general.conversation + '/messages', 'POST', { body: 'Check @{' + blake.id + '}' }).then((r) => r.json())

  equal((await casey.request('/reports', 'POST', { message: msg._id, reason: 'No access' })).status, 404)
  equal((await blake.request('/reports', 'POST', { message: msg._id, reason: 'Spam test' })).status, 201)

  const reports = await alex.request('/admin/audit?reports=true').then((r) => r.json())
  equal(reports.length, 1)
  equal((await alex.request('/admin/reports/' + reports[0]._id, 'PATCH', { remove: true })).status, 204)
  const removed = await Message.findById(msg._id).lean()
  ok(removed.deletedAt)
  equal(removed.mentionsAll, false)
  equal(removed.mentionedUsers.length, 0)

  // Team/channel rename and General protection
  equal((await alex.request('/admin/teams/' + team._id, 'PATCH', { name: 'Core Platform' })).status, 204)
  equal((await alex.request('/admin/channels/' + general._id, 'PATCH', { name: 'Main' })).status, 404)
  equal((await alex.request('/admin/channels/' + custom._id, 'PATCH', { name: 'General' })).status, 409)
  equal((await alex.request('/admin/channels/' + custom._id, 'PATCH', { name: 'Incidents' })).status, 204)

  // Analytics returns 7 UTC days
  const analytics = await alex.request('/admin/analytics').then((r) => r.json())
  equal(analytics.days.length, 7)

  // Organization & Department CRUD + duplicate protection + assignment
  equal((await alex.request('/admin/organization', 'PUT', { name: 'Unison Labs' })).status, 204)
  const dept = await alex.request('/admin/organization/departments', 'POST', { name: 'Engineering' }).then((r) => r.json())
  equal((await alex.request('/admin/organization/departments', 'POST', { name: 'engineering' })).status, 409)
  equal((await alex.request('/admin/organization/departments/' + dept._id, 'PATCH', { name: 'Product Eng' })).status, 204)
  equal((await alex.request('/admin/organization/members/' + blake.id, 'PUT', { department: dept._id })).status, 204)
  const org = await alex.request('/admin/organization').then((r) => r.json())
  equal(org.name, 'Unison Labs')
  equal(org.departments[0].count, 1)

  // Admin cannot edit own access; disabling Casey revokes active session
  equal((await alex.request('/admin/users/' + alex.id, 'PATCH', { disabled: true })).status, 400)
  equal((await alex.request('/admin/users/' + casey.id, 'PATCH', { disabled: true })).status, 200)
  equal((await casey.request('/auth/me')).status, 401)
})
