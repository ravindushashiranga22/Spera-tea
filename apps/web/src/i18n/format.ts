"use client"

import { formatDate, formatDateTime, formatTime } from "./dates"
import { useI18n } from "./provider"

/** Dates and times in the current language. */
export function useDates() {
  const { locale } = useI18n()
  return {
    dateTime: (iso?: string | null) => (iso ? formatDateTime(new Date(iso), locale) : "—"),
    time: (iso?: string | null) => (iso ? formatTime(new Date(iso), locale) : "—"),
    date: (iso?: string | null) => (iso ? formatDate(new Date(iso), locale) : "—"),
  }
}
