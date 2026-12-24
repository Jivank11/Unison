import { Router } from 'express'
import { z } from 'zod'
import { Conversation } from '../models/index.js'
import { HttpError, id, parse, text } from '../middleware/http.js'
import { activeUsers, cardFields, same } from '../services/access.js'
import { restrictChannelMeetings } from '../services/channels.js'
import { unreadByConversation } from '../services/unread.js'

const active = { kind: 'independent', groupDeletedAt: null }
const input = z.object({ title: text(100), description: z.string().trim().max(500).default('') })
const rosterInput = z.object({ members: z.array(id).max(100).default([]) })

export function independentChannelRoutes(events) {
  const router = Router()

  router.get('/channels', async (req, res) => {
    const filter = { ...active, members: req.user._id }
    const [channels, counts] = await Promise.all([
      Conversation.find(filter).select('title description members creator').sort('title'),
      unreadByConversation(filter, req.user._id),
    ])
    const unread = new Map(counts.map(({ _id, total }) => [String(_id), total]))
    res.json(channels.map((channel) => summary(channel, req.user.id, unread.get(channel.id) || 0)))
  })

  router.post('/channels', async (req, res) => {
    const { members } = parse(rosterInput, req.body)
    const channel = await Conversation.create({
      ...parse(input, req.body),
      kind: 'independent',
      creator: req.user.id,
      members: await activeUsers([req.user.id, ...members]),
    })
    publish(events, channel)
    res.status(201).json(summary(channel, req.user.id))
  })

  router.param('independentId', async (req, _res, next, value) => {
    req.channel = await Conversation.findOne({ ...active, _id: parse(id, value), members: req.user.id })
    if (!req.channel) throw new HttpError(404, 'Channel not found')
    next()
  })

  const path = '/channels/:independentId'

  router.get(path, async (req, res) => {
    await req.channel.populate('members', cardFields)
    res.json(summary(req.channel, req.user.id))
  })

  router.patch(path, ownerOnly, async (req, res) => {
    const updated = await Conversation.findOneAndUpdate(ownerFilter(req), { $set: parse(input, req.body) }, { returnDocument: 'after' })
    if (!updated) throw new HttpError(404, 'Channel not found')
    publish(events, updated)
    res.json(summary(updated, req.user.id))
  })

  router.post(path + '/members', ownerOnly, async (req, res) => {
    const { members } = parse(rosterInput, req.body)
    const users = await activeUsers(members)
    const updated = await Conversation.findOneAndUpdate(ownerFilter(req), { $addToSet: { members: { $each: users } } }, { returnDocument: 'after' })
    if (!updated) throw new HttpError(404, 'Channel not found')
    publish(events, updated)
    res.json(summary(updated, req.user.id))
  })

  router.delete(path + '/members/:userId', ownerOnly, async (req, res) => {
    await removeMember(req, events, parse(id, req.params.userId), ownerFilter(req))
    res.sendStatus(204)
  })

  router.delete(path + '/membership', async (req, res) => {
    await removeMember(req, events, req.user.id, { ...active, _id: req.channel.id, members: req.user.id })
    res.sendStatus(204)
  })

  router.delete(path, ownerOnly, async (req, res) => {
    const channel = await Conversation.findOneAndUpdate(ownerFilter(req), { $set: { groupDeletedAt: new Date() } })
    if (!channel) throw new HttpError(404, 'Channel not found')
    publish(events, channel, { removed: true })
    await restrictChannelMeetings(events, channel.id, [])
    res.sendStatus(204)
  })

  return router
}

function ownerOnly(req, _res, next) {
  if (!same(req.channel.creator, req.user.id)) throw new HttpError(403, 'Only the channel owner can do that')
  next()
}

const ownerFilter = (req) => ({ ...active, _id: req.channel.id, creator: req.user.id })

function summary(channel, user, unread = 0) {
  return {
    _id: channel.id,
    title: channel.title,
    description: channel.description,
    owner: channel.creator,
    members: channel.members,
    memberCount: channel.members.length,
    role: same(channel.creator, user) ? 'owner' : 'member',
    unread,
  }
}

function publish(events, channel, fields = {}) {
  events.publish(channel.members, 'conversation', { id: channel.id, independent: true, ...fields })
}

async function removeMember(req, events, user, filter) {
  if (same(req.channel.creator, user)) throw new HttpError(403, 'The channel owner cannot leave or be removed')
  const channel = await Conversation.findOneAndUpdate({ ...filter, members: user }, { $pull: { members: user } }, { returnDocument: 'after' })
  if (!channel) throw new HttpError(404, 'Channel member not found')
  publish(events, channel)
  events.publish([user], 'conversation', { id: channel.id, removed: true, independent: true })
  await restrictChannelMeetings(events, channel.id, channel.members)
}
