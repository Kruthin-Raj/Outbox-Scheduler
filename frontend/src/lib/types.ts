// Shapes of the backend's JSON responses.

export type EmailStatus = 'scheduled' | 'sending' | 'sent' | 'failed' | 'cancelled'

export interface User {
  id: string
  name: string
  email: string
  avatarUrl: string | null
}

export interface AuthResponse {
  token: string
  user: User
}

export interface ServerConfig {
  google: boolean
  slack: boolean
}

export interface EmailSummary {
  id: string
  campaignId: string
  to: string
  subject: string
  preview: string
  senderEmail: string
  status: EmailStatus
  scheduledAt: string
  deferredUntil: string | null
  sentAt: string | null
  previewUrl: string | null
  attempts: number
  error: string | null
  starred: boolean
}

export interface EmailDetail extends EmailSummary {
  userId: string
  senderId: string
  position: number
  bodyHtml: string
  bodyText: string
  hourlyLimit: number | null
  delaySeconds: number
  messageId: string | null
  createdAt: string
  updatedAt: string
}

export type MailboxTab = 'scheduled' | 'sent'

export interface EmailPage {
  items: EmailSummary[]
  total: number
  page: number
  pageSize: number
  searchEngine: 'elasticsearch' | 'postgres' | null
}

export interface Sender {
  id: string
  email: string
  usedThisHour: number
}

export interface SendersResponse {
  senders: Sender[]
  hourlyLimitPerSender: number
  windowResetsAt: string
}

export interface Stats extends SendersResponse {
  counts: Record<EmailStatus, number>
  queue: Record<string, number>
}

export interface ScheduleRequest {
  senderId: string
  recipients: string[]
  subject: string
  bodyHtml: string
  startAt: string | null
  delaySeconds: number
  hourlyLimit: number | null
}

export interface ScheduleResponse {
  campaignId: string
  count: number
  firstSendAt: string
  lastSendAt: string
}

export interface SlackStatus {
  configured: boolean
  connected: boolean
  teamName: string | null
  channel: string | null
  connectedAt: string | null
}

export interface FieldError {
  field: string
  message: string
}
