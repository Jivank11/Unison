import mongoose from 'mongoose'

const { Schema } = mongoose
const ref = (model, required = true) => ({ type: Schema.Types.ObjectId, ref: model, required })
const names = (max) => ({ type: String, trim: true, maxlength: max, required: true })

function model(name, fields, indexes = []) {
  const schema = new Schema(fields, { timestamps: true })
  for (const [keys, options] of indexes) schema.index(keys, options)
  return mongoose.model(name, schema)
}

export const User = model('User', {
  name: names(80),
  email: { ...names(254), lowercase: true, unique: true },
  password: { ...names(100), select: false },
  role: { type: String, enum: ['user', 'admin'], default: 'user' },
  disabled: { type: Boolean, default: false },
  status: { type: String, enum: ['Available', 'Busy', 'Away', 'Do Not Disturb'], default: 'Available' },
  statusMessage: { type: String, maxlength: 120, default: '' },
  theme: { type: String, enum: ['light', 'dark'], default: 'light' },
  notifications: { type: Boolean, default: true },
  emailNotifications: { type: Boolean, default: false },
  emailVerifiedAt: Date,
  resetHash: { type: String, select: false },
  resetExpires: { type: Date, select: false },
  credentialVersion: { type: Number, default: 0, select: false },
}, [[{ resetHash: 1 }, { sparse: true }]])

export const Session = model('Session', {
  user: ref('User'),
  expiresAt: { type: Date, required: true },
  version: { type: Number, required: true },
}, [[{ expiresAt: 1 }, { expireAfterSeconds: 0 }], [{ user: 1 }]])
