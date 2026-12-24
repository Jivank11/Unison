import { equal, ok } from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'
import { io as client } from 'socket.io-client'
import { Meeting } from '../src/models/index.js'
import { deliverReminders } from '../src/services/reminders.js'
import { purgeDeletedTeams } from '../src/services/team-deletion.js'
import { fixture } from '../test-support/fixture.js'

const password = 'meetings-isolated-password'

async function connect(base, token, context) {
  const socket = client(base, { auth: { token }, transports: ['websocket'] })
  context.after(() => socket.disconnect())
  await once(socket, 'connect')
  return socket
}

test('meetings signaling, lobby, recording consent, channel edits, revocation, and purge', async (context) => {
  const { base, call, events } = await fixture(context)
  async function register(name) {
    const response = await call('/auth/register', { method: 'POST', body: {
      name, email: name.toLowerCase() + '@example.test', password,
    } })
    equal(response.status, 201)
    const { user, token } = await response.json()
    return {
      id: user.id,
      token,
      request: (path, method, body) => call(path, { token, method, body }),
    }
  }
  const [alex, blake, casey] = await Promise.all(['Alex', 'Blake', 'Casey'].map(register))

  const ice = await alex.request('/ice').then((response) => response.json())
  ok(Array.isArray(ice))

  // Direct instant call, signaling, mute, recording consent, and removal
  const alexSocket = await connect(base, alex.token, context)
  const blakeSocket = await connect(base, blake.token, context)
  const incoming = once(blakeSocket, 'incoming-call')
  const created = await alex.request('/meetings', 'POST', { title: 'Sync', participants: [blake.id], video: true })
  equal(created.status, 201)
  const meeting = await created.json()
  equal(meeting.instant, true)
  const [ring] = await incoming
  equal(ring.id, meeting._id)

  // Reject malformed cancel payloads instead of silently cancelling
  equal((await alex.request('/meetings/' + meeting._id, 'PATCH', { cancelled: true, title: 123 })).status, 400)
  equal((await alex.request('/meetings/' + meeting._id, 'PATCH', { cancelled: true, extra: true })).status, 400)

  const dismiss = once(blakeSocket, 'call-dismissed')
  equal((await blake.request('/meetings/' + meeting._id + '/dismiss-call', 'POST')).status, 204)
  equal((await dismiss)[0].id, meeting._id)

  const alexJoin = await alexSocket.emitWithAck('meeting:join', meeting._id)
  equal(alexJoin.peers.length, 0)
  const joinedNotice = once(alexSocket, 'meeting:peer-joined')
  const blakeJoin = await blakeSocket.emitWithAck('meeting:join', meeting._id)
  equal(blakeJoin.peers.length, 1)
  equal(blakeJoin.peers[0].id, alexSocket.id)
  equal((await joinedNotice)[0].id, blakeSocket.id)

  const receivedSignal = once(blakeSocket, 'meeting:signal')
  alexSocket.emit('meeting:signal', { target: blakeSocket.id, description: { type: 'offer', sdp: 'v=0' } })
  const [signal] = await receivedSignal
  equal(signal.from.id, alexSocket.id)
  equal(signal.description.type, 'offer')

  const requestedAlex = once(alexSocket, 'meeting:recording')
  const requestedBlake = once(blakeSocket, 'meeting:recording')
  equal((await alexSocket.emitWithAck('meeting:control', { action: 'request-recording' })).error, undefined)
  const [reqEvent] = await requestedAlex
  equal(reqEvent.state, 'requested')
  equal((await requestedBlake)[0].round, reqEvent.round)

  const approved = once(alexSocket, 'meeting:recording')
  equal((await alexSocket.emitWithAck('meeting:control', { action: 'consent', round: reqEvent.round, consent: true })).error, undefined)
  equal((await blakeSocket.emitWithAck('meeting:control', { action: 'consent', round: reqEvent.round, consent: true })).error, undefined)
  equal((await approved)[0].state, 'approved')

  const stopped = once(blakeSocket, 'meeting:recording')
  equal((await alexSocket.emitWithAck('meeting:control', { action: 'stop-recording' })).error, undefined)
  equal((await stopped)[0].state, 'stopped')

  const muted = once(blakeSocket, 'meeting:mute')
  equal((await alexSocket.emitWithAck('meeting:control', { action: 'mute', target: blakeSocket.id })).error, undefined)
  await muted

  const removed = once(blakeSocket, 'meeting:ended')
  equal((await alexSocket.emitWithAck('meeting:control', { action: 'remove', target: blakeSocket.id })).error, undefined)
  equal((await removed)[0], 'The organizer removed you from the call')
  ok((await blakeSocket.emitWithAck('meeting:join', meeting._id)).error)
  alexSocket.emit('meeting:leave')

  // Lobby wait, deny, stale-admit clear on restrict, and admit flow
  const caseySocket = await connect(base, casey.token, context)
  const start = new Date(Date.now() + 60_000).toISOString()
  const end = new Date(Date.now() + 3_600_000).toISOString()
  const lobbyMeeting = await alex.request('/meetings', 'POST', {
    title: 'Design Review', participants: [blake.id, casey.id], startsAt: start, endsAt: end, lobby: true,
  }).then((response) => response.json())
  equal(lobbyMeeting.instant, false)
  await alexSocket.emitWithAck('meeting:join', lobbyMeeting._id)
  const waitingLobby = once(alexSocket, 'meeting:lobby')
  equal((await blakeSocket.emitWithAck('meeting:join', lobbyMeeting._id)).waiting, true)
  const [lobbyList] = await waitingLobby
  equal(lobbyList.length, 1)
  const admitted = once(blakeSocket, 'meeting:admitted')
  equal((await alexSocket.emitWithAck('meeting:control', { action: 'admit', target: blakeSocket.id })).error, undefined)
  await admitted

  // Restricting Blake before join clears admittedMeeting so re-adding requires lobby again
  equal((await alex.request('/meetings/' + lobbyMeeting._id, 'PATCH', {
    title: 'Design Review', participants: [casey.id], startsAt: start, endsAt: end,
  })).status, 200)
  equal((await alex.request('/meetings/' + lobbyMeeting._id, 'PATCH', {
    title: 'Design Review', participants: [blake.id, casey.id], startsAt: start, endsAt: end,
  })).status, 200)
  equal((await blakeSocket.emitWithAck('meeting:join', lobbyMeeting._id)).waiting, true)
  const reAdmitted = once(blakeSocket, 'meeting:admitted')
  equal((await alexSocket.emitWithAck('meeting:control', { action: 'admit', target: blakeSocket.id })).error, undefined)
  await reAdmitted
  equal((await blakeSocket.emitWithAck('meeting:join', lobbyMeeting._id)).peers.length, 1)

  const caseyWaiting = once(alexSocket, 'meeting:lobby')
  equal((await caseySocket.emitWithAck('meeting:join', lobbyMeeting._id)).waiting, true)
  await caseyWaiting
  const denied = once(caseySocket, 'meeting:ended')
  equal((await alexSocket.emitWithAck('meeting:control', { action: 'deny', target: caseySocket.id })).error, undefined)
  equal((await denied)[0], 'The organizer declined your lobby request')

  blakeSocket.emit('meeting:leave')
  alexSocket.emit('meeting:leave')
  equal((await alex.request('/meetings/' + lobbyMeeting._id, 'PATCH', { cancelled: true })).status, 200)

  // Channel meeting PATCH preserves channelConversation + restrictChannelMeetings + purge cleanup
  const team = await alex.request('/teams', 'POST', { name: 'Engineering', members: [blake.id, casey.id] }).then((response) => response.json())
  const channel = await alex.request('/teams/' + team._id + '/channels', 'POST', { name: 'Standup', private: false }).then((response) => response.json())
  const teamDetail = await alex.request('/teams/' + team._id).then((response) => response.json())
  const standupRoom = teamDetail.channels.find((item) => item._id === channel._id).conversation
  const channelCall = await alex.request('/meetings', 'POST', { title: 'Daily', conversation: standupRoom }).then((response) => response.json())
  equal(channelCall.channelConversation, standupRoom)

  const edited = await alex.request('/meetings/' + channelCall._id, 'PATCH', {
    title: 'Daily Updated', startsAt: start, endsAt: end,
  }).then((response) => response.json())
  equal(edited.channelConversation, standupRoom)
  equal(edited.participants.length, 3)

  const dm = await alex.request('/conversations', 'POST', { members: [blake.id] }).then((response) => response.json())
  equal((await alex.request('/meetings/' + channelCall._id, 'PATCH', {
    title: 'Daily Moved', startsAt: start, endsAt: end, conversation: dm._id,
  })).status, 400)

  await alexSocket.emitWithAck('meeting:join', channelCall._id)
  await blakeSocket.emitWithAck('meeting:join', channelCall._id)
  const kicked = once(blakeSocket, 'meeting:ended')
  equal((await alex.request('/teams/' + team._id + '/channels/' + channel._id, 'PATCH', {
    name: 'Standup', private: true, members: [alex.id],
  })).status, 200)
  await kicked

  // Deleting the team cancels active channel meeting and purge removes the Meeting doc
  equal((await alex.request('/teams/' + team._id, 'DELETE')).status, 204)
  equal((await Meeting.findById(channelCall._id)).cancelled, true)
  await purgeDeletedTeams(Date.now() + 61_000)
  equal(await Meeting.exists({ _id: channelCall._id }), null)

  // Calendar range query, RSVP (including newly joined channel member), reschedule reset, and live reminders
  const calTeam = await alex.request('/teams', 'POST', { name: 'Calendar Team', members: [blake.id] }).then((response) => response.json())
  const calDetail = await alex.request('/teams/' + calTeam._id).then((response) => response.json())
  const calRoom = calDetail.channels.find((item) => item.name === 'General').conversation
  const scheduledStart = new Date(Date.now() + 10 * 60_000).toISOString()
  const scheduledEnd = new Date(Date.now() + 70 * 60_000).toISOString()
  const scheduled = await alex.request('/meetings', 'POST', {
    title: 'Planning',
    conversation: calRoom,
    startsAt: scheduledStart,
    endsAt: scheduledEnd,
    reminderMinutes: 15,
  }).then((response) => response.json())
  ok(scheduled.reminderAt)
  equal(scheduled.reminderMinutes, 15)

  // Casey joins the team AFTER meeting creation and can still RSVP
  equal((await alex.request('/teams/' + calTeam._id + '/members', 'POST', { members: [casey.id] })).status, 200)
  equal((await casey.request('/meetings/' + scheduled._id + '/rsvp', 'PUT', { response: 'accepted' })).status, 204)
  equal((await blake.request('/meetings/' + scheduled._id + '/rsvp', 'PUT', { response: 'declined' })).status, 204)
  const fetchedScheduled = await alex.request('/meetings/' + scheduled._id).then((response) => response.json())
  equal(fetchedScheduled.responses[casey.id], 'accepted')
  equal(fetchedScheduled.responses[blake.id], 'declined')

  const upcomingList = await alex.request('/meetings?upcoming=true').then((response) => response.json())
  ok(upcomingList.some((item) => item._id === scheduled._id))

  // deliverReminders skips declined Blake, notifies Alex, and unsets reminderAt
  const alexReminder = once(alexSocket, 'meeting-reminder')
  let blakeGotReminder = false
  blakeSocket.once('meeting-reminder', () => { blakeGotReminder = true })
  await deliverReminders(events, new Date(scheduledStart))
  equal((await alexReminder)[0].id, scheduled._id)
  equal(blakeGotReminder, false)
  equal((await Meeting.findById(scheduled._id)).reminderAt, undefined)

  // Rescheduling clears prior RSVP responses; cancelling unsets reminderAt
  const rescheduled = await alex.request('/meetings/' + scheduled._id, 'PATCH', {
    title: 'Planning Moved',
    startsAt: new Date(Date.now() + 2 * 3_600_000).toISOString(),
    endsAt: new Date(Date.now() + 3 * 3_600_000).toISOString(),
    reminderMinutes: 5,
  }).then((response) => response.json())
  equal(Object.keys(rescheduled.responses || {}).length, 0)
  equal(rescheduled.reminderMinutes, 5)
  ok(rescheduled.reminderAt)
  equal((await alex.request('/meetings/' + scheduled._id, 'PATCH', { cancelled: true })).status, 200)
  equal((await Meeting.findById(scheduled._id)).reminderAt, undefined)
})
