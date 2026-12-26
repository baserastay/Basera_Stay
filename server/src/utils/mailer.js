// Sends email through the SMTP account in server/.env (SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM).
import nodemailer from 'nodemailer'
import { env } from '../config/env.js'
import { breaker } from './breaker.js'

const server = breaker('The mail server')

export const mailReady = () => !!(env.SMTP_HOST && (env.MAIL_FROM || env.SMTP_USER))
let transport
export async function sendMail(message) {
  transport ??= nodemailer.createTransport({
    host: env.SMTP_HOST, port: env.SMTP_PORT, secure: env.SMTP_PORT === 465,
    ...(env.SMTP_USER && { auth: { user: env.SMTP_USER, pass: env.SMTP_PASS } }),
    connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000,
  })
  return server(() => transport.sendMail({ from: env.MAIL_FROM || `"Basera Stay's" <${env.SMTP_USER}>`, ...message }))
}
