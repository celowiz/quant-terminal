'use client'
import { EWAVEView } from '@/views/fn/ewave'
import { usePageTitle } from '@/hooks/usePageTitle'

export default function View({ ticker }: { ticker: string }) {
  usePageTitle(`EWAVE ${ticker}`)
  return <EWAVEView ticker={ticker} />
}
