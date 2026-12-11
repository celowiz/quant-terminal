'use client'
import { EWAVView } from '@/views/fn/ewave'
import { usePageTitle } from '@/hooks/usePageTitle'

export default function View({ ticker }: { ticker: string }) {
  usePageTitle(`EWAV ${ticker}`)
  return <EWAVView ticker={ticker} />
}
