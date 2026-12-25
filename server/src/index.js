import { createServer } from 'node:http'
import mongoose from 'mongoose'
import { createApp } from './app.js'
import { createAuth } from './services/auth.js'
import { createIceConfig } from './services/ice.js'
import { createMailer } from './services/mail.js'
import { createStorage } from './services/storage.js'
import { startReminders } from './services/reminders.js'
import { backfillGeneralChannels } from './services/channels.js'
import { startTeamDeletion } from './services/team-deletion.js'
import { workspaceRoutes } from './routes/index.js'
import { createRealtime } from './sockets/index.js'

const port = Number(process.env.PORT ?? 4000)
const clientOrigin = process.env.CLIENT_ORIGIN ?? 'http://localhost:5173'
const host = process.env.HOST ?? (process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1')

const auth = createAuth(process.env.JWT_SECRET)
const mail = createMailer({
  smtpUrl: process.env.SMTP_URL,
  resendKey: process.env.RESEND_API_KEY,
  from: process.env.MAIL_FROM,
  clientOrigin,
  production: process.env.NODE_ENV === 'production',
})

const storage = createStorage({ cloud: Boolean(process.env.CLOUDINARY_URL) })
await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/unison')
await backfillGeneralChannels()
startTeamDeletion(storage)

const iceServers = createIceConfig({
  staticServers: process.env.ICE_SERVERS_JSON,
  turnUrls: process.env.TURN_URLS,
  turnSecret: process.env.TURN_SHARED_SECRET,
})
const events = createRealtime({ auth, origin: clientOrigin })
events.email = mail?.notification
const app = createApp({
  readiness: async () => mongoose.connection.readyState === 1,
  clientOrigin,
  auth,
  sendReset: mail?.reset,
  workspace: workspaceRoutes(events, { iceServers, storage }),
  onSessionRevoked: events.disconnect,
  trustProxy: Number(process.env.TRUST_PROXY ?? 0),
})

const server = createServer(app)
events.attach(server)
startReminders(events)

server.listen(port, host, () => console.log('Unison API listening on port %d', port))
