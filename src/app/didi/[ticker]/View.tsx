'use client'
import { DIDIView } from '@/views/fn/didi'
import { usePageTitle } from '@/hooks/usePageTitle'

export default function View({ ticker }: { ticker: string }) {
  usePageTitle('DIDI ' + ticker)
  return <DIDIView ticker={ticker} />
}
