import { Router } from 'express'
import { createStorage } from '../services/storage.js'
import { chatRoutes } from './chat.js'
import { teamRoutes } from './teams.js'
import { independentChannelRoutes } from './independent-channels.js'
import { meetingRoutes } from './meetings.js'
import { fileRoutes } from './files.js'
import { activityRoutes } from './activity.js'

export function workspaceRoutes(events, { iceServers = [], storage = createStorage() } = {}) {
  const router = Router()
  router.use(chatRoutes(events))
  router.use(teamRoutes(events))
  router.use(independentChannelRoutes(events))
  router.use(meetingRoutes(events, iceServers))
  router.use(fileRoutes(storage))
  router.use(activityRoutes(events))
  return router
}
