import { equal, match, ok } from 'node:assert/strict'
import { test } from 'node:test'
import { fixture } from '../test-support/fixture.js'

const password = 'avatars-isolated-password'
const pngBytes = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
  'base64',
)

test('custom avatars validate type/size, cache-bust, isolate access, and omit binary fields in JSON', async (context) => {
  const { base, call } = await fixture(context)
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

  // User avatar: rejects spoofed/oversized, sets ?v= cache-buster
  const spoofed = await fetch(base + '/api/auth/me/avatar', {
    method: 'PUT',
    headers: { Authorization: 'Bearer ' + alex.token, 'Content-Type': 'image/png' },
    body: Buffer.from('not a png'),
  })
  equal(spoofed.status, 415)
  const tooBig = await fetch(base + '/api/auth/me/avatar', {
    method: 'PUT',
    headers: { Authorization: 'Bearer ' + alex.token, 'Content-Type': 'image/png' },
    body: Buffer.alloc(1024 * 1024 + 1, 0),
  })
  equal(tooBig.status, 413)
  const me = await fetch(base + '/api/auth/me/avatar', {
    method: 'PUT',
    headers: { Authorization: 'Bearer ' + alex.token, 'Content-Type': 'image/png' },
    body: pngBytes,
  }).then((r) => r.json())
  match(me.avatar, /^\/auth\/avatars\/.+\?v=\d+$/)
  equal((await blake.request(me.avatar)).status, 200)
  equal((await blake.request('/auth/avatars/' + casey.id)).status, 404)

  // Group avatar: only owner/admins can set; binary fields omitted from list
  const group = await alex.request('/conversations', 'POST', { title: 'Design', members: [blake.id] }).then((r) => r.json())
  equal((await fetch(base + '/api/conversations/' + group._id + '/avatar', {
    method: 'PUT',
    headers: { Authorization: 'Bearer ' + blake.token, 'Content-Type': 'image/png' },
    body: pngBytes,
  })).status, 403)
  equal((await fetch(base + '/api/conversations/' + group._id + '/avatar', {
    method: 'PUT',
    headers: { Authorization: 'Bearer ' + alex.token, 'Content-Type': 'image/png' },
    body: pngBytes,
  })).status, 204)
  const listed = await alex.request('/conversations').then((r) => r.json())
  const groupRow = listed.find((item) => item._id === group._id)
  ok(groupRow.avatar)
  equal(groupRow.avatarData, undefined)
  equal((await blake.request(groupRow.avatar)).status, 200)
  equal((await casey.request(groupRow.avatar)).status, 404)

  // Team multipart avatar: omits binary fields, rejects non-members & >1 MB
  const bigForm = new FormData()
  bigForm.set('team', JSON.stringify({ name: 'Huge' }))
  bigForm.set('avatar', new Blob([Buffer.alloc(1024 * 1024 + 1, 0)], { type: 'image/png' }), 'big.png')
  equal((await fetch(base + '/api/teams', {
    method: 'POST', headers: { Authorization: 'Bearer ' + alex.token }, body: bigForm,
  })).status, 413)
  const teamForm = new FormData()
  teamForm.set('team', JSON.stringify({ name: 'Brand', members: [blake.id] }))
  teamForm.set('avatar', new Blob([pngBytes], { type: 'image/png' }), 'team.png')
  const team = await fetch(base + '/api/teams', {
    method: 'POST', headers: { Authorization: 'Bearer ' + alex.token }, body: teamForm,
  }).then((r) => r.json())
  ok(team.avatar)
  equal(team.avatarData, undefined)
  equal((await blake.request(team.avatar)).status, 200)
  equal((await casey.request(team.avatar)).status, 404)

  // Independent channel multipart avatar
  const chForm = new FormData()
  chForm.set('channel', JSON.stringify({ title: 'Cross', members: [blake.id] }))
  chForm.set('avatar', new Blob([pngBytes], { type: 'image/png' }), 'ch.png')
  const channel = await fetch(base + '/api/channels', {
    method: 'POST', headers: { Authorization: 'Bearer ' + alex.token }, body: chForm,
  }).then((r) => r.json())
  ok(channel.avatar)
  equal((await blake.request(channel.avatar)).status, 200)
  equal((await casey.request(channel.avatar)).status, 404)
})
