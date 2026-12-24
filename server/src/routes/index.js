import { Router } from 'express'
import { chatRoutes } from './chat.js'
import { teamRoutes } from './teams.js'
import { independentChannelRoutes } from './independent-channels.js'
import { meetingRoutes } from './meetings.js'

export function workspaceRoutes(events, { iceServers = [] } = {}) {
  const router = Router()
  router.use(chatRoutes(events))
  router.use(teamRoutes(events))
  router.use(independentChannelRoutes(events))
  router.use(meetingRoutes(events, iceServers))
  return router
}
