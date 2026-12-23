'use client'
import { BTSTView } from '@/views/fn/btst'
import { usePageTitle } from '@/hooks/usePageTitle'

export default function View({ ticker }: { ticker: string }) {
  usePageTitle('BACK ' + ticker)
  return <BTSTView ticker={ticker} />
}
