'use client'
import { EWAVView } from '@/views/fn/ewave'
import { usePageTitle } from '@/hooks/usePageTitle'

export default function Page() {
  usePageTitle('EWAV')
  return <EWAVView ticker="PETR4.SA" />
}
