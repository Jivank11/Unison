import mongoose from 'mongoose'
import { createApp } from './app.js'

const port = Number(process.env.PORT ?? 4000)
const clientOrigin = process.env.CLIENT_ORIGIN ?? 'http://localhost:5173'
const host = process.env.HOST ?? (process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1')

await mongoose.connect(process.env.MONGODB_URI ?? 'mongodb://127.0.0.1:27017/unison')

const app = createApp({
  readiness: async () => mongoose.connection.readyState === 1,
  clientOrigin,
  trustProxy: Number(process.env.TRUST_PROXY ?? 0),
})

app.listen(port, host, () => console.log('Unison API listening on port %d', port))
