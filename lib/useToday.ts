'use client'
import { useSyncExternalStore } from 'react'
import { localToday } from './stayDates'

/** Today of the visitor. '' in the HTML from the server: pages are prepared earlier and elsewhere, so a date written there would stay wrong */
export const useToday = () => useSyncExternalStore(() => () => {}, localToday, () => '')
