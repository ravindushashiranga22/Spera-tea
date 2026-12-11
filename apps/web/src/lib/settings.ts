/** System settings as returned by GET /api/settings (readable by every signed-in user). */
export interface SystemSettings {
  maxOpenRequestsPerUser: number
  notificationSoundDefault: boolean
  requestCutoffMessage?: string
  updatedAt: string | null
}
