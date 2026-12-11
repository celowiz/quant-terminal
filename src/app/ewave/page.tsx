'use client'
import { EWAVEView } from '@/views/fn/ewave'
import { usePageTitle } from '@/hooks/usePageTitle'

export default function Page() {
  usePageTitle('EWAVE')
  return <EWAVEView ticker="PETR4.SA" />
}
