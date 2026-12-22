import { Router } from 'express'
import { chatRoutes } from './chat.js'

export function workspaceRoutes(events) {
  const router = Router()
  router.use(chatRoutes(events))
  return router
}
