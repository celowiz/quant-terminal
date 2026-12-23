'use client'
import { VCONEView } from '@/views/fn/vcone'
import { usePageTitle } from '@/hooks/usePageTitle'

export default function Page() {
  usePageTitle('VCONE')
  return <VCONEView ticker="PETR4.SA" />
}
