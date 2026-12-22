import { Conversation, User } from '../models/index.js'
import { HttpError } from '../middleware/http.js'

export const same = (left, right) => String(left) === String(right)
export const includes = (values, value) => values.some((item) => same(item, value))
export const cardFields = 'name status statusMessage'

export async function activeUsers(values) {
  const users = [...new Set(values.map((value) => String(value).toLowerCase()))]
  if (await User.countDocuments({ _id: { $in: users }, disabled: false }) !== users.length) {
    throw new HttpError(400, 'One or more people are unavailable')
  }
  return users
}

export function conversationFilter(userId) {
  return { groupDeletedAt: null, members: userId, kind: { $in: ['direct', 'group'] } }
}

export async function conversationAccess(conversationId, userId) {
  const conversation = await Conversation.findOne({ _id: conversationId, ...conversationFilter(userId) })
  if (!conversation) throw new HttpError(404, 'Conversation not found')
  return conversation
}

export function conversationAudience(conversation) {
  return conversation.members
}

export function searchTerm(value) {
  return String(value || '').trim().slice(0, 100).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function clearedAt(conversation, user) {
  return conversation.clearedAt?.get?.(String(user)) ?? conversation.clearedAt?.[String(user)]
}

export function visibleHistory(conversation, user) {
  const cleared = clearedAt(conversation, user)
  return cleared ? { createdAt: { $gt: cleared } } : {}
}
