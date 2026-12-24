import { equal, ok } from 'node:assert/strict'
import { test } from 'node:test'
import { Attachment } from '../src/models/index.js'
import { maxFileSize } from '../src/routes/files.js'
import { purgeDeletedTeams } from '../src/services/team-deletion.js'
import { fixture } from '../test-support/fixture.js'

const password = 'files-isolated-password'
// Minimal valid 1x1 PNG
const pngBytes = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
  'base64',
)

test('file uploads validate magic bytes/size, scope access, attach to messages, and purge with teams', async (context) => {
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
  const dm = await alex.request('/conversations', 'POST', { members: [blake.id] }).then((r) => r.json())

  async function upload(user, conversationId, bytes, name, mime) {
    const form = new FormData()
    form.append('file', new Blob([bytes], { type: mime }), name)
    return fetch(base + '/api/files/' + conversationId, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + user.token },
      body: form,
    })
  }

  // Reject spoofed file types (415) and oversized files (413)
  equal((await upload(alex, dm._id, Buffer.from('not an image'), 'fake.png', 'image/png')).status, 415)
  equal((await upload(alex, dm._id, Buffer.alloc(maxFileSize + 1, 0), 'huge.png', 'image/png')).status, 413)

  // Upload valid PNG; private until attached to a message
  const uploaded = await upload(alex, dm._id, pngBytes, 'pixel.png', 'image/png')
  equal(uploaded.status, 201)
  const file = await uploaded.json()
  equal(file.mime, 'image/png')
  equal((await alex.request('/files/' + file._id + '/content')).status, 200)
  equal((await blake.request('/files/' + file._id + '/content')).status, 404)
  equal((await casey.request('/files/' + file._id + '/content')).status, 404)

  // Duplicate IDs rejected; attaching once shares with Blake (never Casey)
  equal((await alex.request('/conversations/' + dm._id + '/messages', 'POST', { attachments: [file._id, file._id] })).status, 400)
  const sent = await alex.request('/conversations/' + dm._id + '/messages', 'POST', { attachments: [file._id] })
  equal(sent.status, 201)
  const msg = await sent.json()
  equal(msg.body, '')
  equal(msg.attachments[0]._id, file._id)

  const blakeDownload = await blake.request('/files/' + file._id + '/content')
  equal(blakeDownload.status, 200)
  equal(blakeDownload.headers.get('content-security-policy'), "default-src 'none'; sandbox")
  equal((await casey.request('/files/' + file._id + '/content')).status, 404)
  ok((await blake.request('/files?q=pixel').then((r) => r.json())).some((item) => item._id === file._id))

  // Soft-deleting the message hides the attachment from Blake again
  equal((await alex.request('/conversations/' + dm._id + '/messages/' + msg._id, 'PATCH', { remove: true })).status, 200)
  equal((await blake.request('/files/' + file._id + '/content')).status, 404)

  // Team deletion purge removes channel attachments
  const team = await alex.request('/teams', 'POST', { name: 'Assets', members: [blake.id] }).then((r) => r.json())
  const detail = await alex.request('/teams/' + team._id).then((r) => r.json())
  const generalRoom = detail.channels.find((item) => item.name === 'General').conversation
  const teamFile = await upload(alex, generalRoom, pngBytes, 'logo.png', 'image/png').then((r) => r.json())
  ok(await Attachment.exists({ _id: teamFile._id }))
  equal((await alex.request('/teams/' + team._id, 'DELETE')).status, 204)
  await purgeDeletedTeams(Date.now() + 61_000)
  equal(await Attachment.exists({ _id: teamFile._id }), null)
})
