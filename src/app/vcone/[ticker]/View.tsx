'use client'
import { VCONEView } from '@/views/fn/vcone'
import { usePageTitle } from '@/hooks/usePageTitle'

export default function View({ ticker }: { ticker: string }) {
  usePageTitle('VCONE ' + ticker)
  return <VCONEView ticker={ticker} />
}
