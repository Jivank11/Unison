import { Channel, Conversation, Invitation, Meeting, Message, Team } from '../models/index.js'

async function purgeChannelData(channels) {
  const conversations = await Conversation.distinct('_id', { kind: 'channel', channel: { $in: channels } })
  await Meeting.deleteMany({ channelConversation: { $in: conversations } })
  await Message.deleteMany({ conversation: { $in: conversations } })
  await Conversation.deleteMany({ _id: { $in: conversations }, kind: 'channel' })
}

export async function purgeDeletedTeams(now = Date.now()) {
  // Let requests authorized before deletion finish before removing their data.
  const deletedAt = { $lte: new Date(now - 60_000) }
  const teams = await Team.find({ deletedAt }).sort('deletedAt').select('_id').limit(10)
  for (const team of teams) {
    try {
      const channels = await Channel.distinct('_id', { team: team.id })
      await purgeChannelData(channels)
      await Invitation.deleteMany({ team: team.id })
      await Channel.deleteMany({ team: team.id })
      await Team.deleteOne({ _id: team.id, deletedAt })
    } catch (error) {
      console.error('Team deletion cleanup failed:', error.code ?? error.name)
    }
  }
  const channels = await Channel.find({ deletedAt }).sort('deletedAt').select('_id').limit(10)
  for (const channel of channels) {
    try {
      await purgeChannelData([channel._id])
      await Channel.deleteOne({ _id: channel.id, deletedAt })
    } catch (error) {
      console.error('Channel deletion cleanup failed:', error.code ?? error.name)
    }
  }
  const independent = { kind: 'independent', groupDeletedAt: deletedAt }
  const conversations = await Conversation.find(independent).sort('groupDeletedAt').select('_id').limit(10)
  for (const channel of conversations) {
    try {
      await Meeting.deleteMany({ channelConversation: channel._id })
      await Message.deleteMany({ conversation: channel._id })
      await Conversation.deleteOne({ ...independent, _id: channel.id })
    } catch (error) {
      console.error('Independent channel cleanup failed:', error.code ?? error.name)
    }
  }
}

export function startTeamDeletion() {
  let running = false
  async function run() {
    if (running) return
    running = true
    try { await purgeDeletedTeams() }
    catch (error) { console.error('Team deletion sweep failed:', error.code ?? error.name) }
    finally { running = false }
  }
  void run()
  setInterval(run, 30_000).unref()
}
