'use client'
import { HYPEView } from '@/views/fn/hype'
import { usePageTitle } from '@/hooks/usePageTitle'

export default function Page() {
  usePageTitle('HYPE')
  return <HYPEView />
}
