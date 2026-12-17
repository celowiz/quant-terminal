'use client'
import { DIDIView } from '@/views/fn/didi'
import { usePageTitle } from '@/hooks/usePageTitle'

export default function Page() {
  usePageTitle('DIDI')
  return <DIDIView ticker="PETR4.SA" />
}
