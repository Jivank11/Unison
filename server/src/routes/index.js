import { Router } from 'express'
import { chatRoutes } from './chat.js'
import { teamRoutes } from './teams.js'
import { independentChannelRoutes } from './independent-channels.js'

export function workspaceRoutes(events) {
  const router = Router()
  router.use(chatRoutes(events))
  router.use(teamRoutes(events))
  router.use(independentChannelRoutes(events))
  return router
}
