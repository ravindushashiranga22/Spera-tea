/** System settings as returned by GET /api/settings (readable by every signed-in user). */
export interface SystemSettings {
  maxOpenRequestsPerUser: number
  notificationSoundDefault: boolean
  requestCutoffMessage?: string
  habitNudgesEnabled: boolean
  officeTimeZone: string
  officeWeekdaysOnly: boolean
  officeStartHour: number
  officeEndHour: number
  updatedAt: string | null
}
