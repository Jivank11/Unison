import express from 'express'
import cors from 'cors'
import helmet from 'helmet'

export function createApp({ clientOrigin, trustProxy, readiness } = {}) {
  const app = express()
  app.disable('x-powered-by')
  if (trustProxy) app.set('trust proxy', trustProxy)
  app.use(helmet())
  if (clientOrigin) app.use(cors({ origin: clientOrigin }))
  app.use(express.json({ limit: '128kb' }))

  app.get('/api/health', (_request, response) => {
    response.set('Cache-Control', 'no-store').json({ status: 'ok' })
  })

  app.get('/api/ready', async (_request, response) => {
    response.set('Cache-Control', 'no-store')
    const ready = readiness ? await readiness().catch(() => false) : true
    response.status(ready ? 200 : 503).json({ status: ready ? 'ready' : 'unavailable' })
  })

  app.use((_request, response) => {
    response.status(404).json({ error: 'Route not found' })
  })

  return app
}
