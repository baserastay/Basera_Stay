'use client'
// In client components: const t = useT(); t('contact.heroTitle'); t('contact.notes', { email })
// In server code (metadata): import { textOf } from '@/lib/texts/groups'
import { useContent } from '../useContent'
import { textOf } from './groups'

export function useT() {
  const content = useContent()
  return (key: string, vars?: Record<string, string | number>) => textOf(content, key, vars)
}
