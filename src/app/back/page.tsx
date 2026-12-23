'use client'
import { BTSTView } from '@/views/fn/btst'
import { usePageTitle } from '@/hooks/usePageTitle'

export default function Page() {
  usePageTitle('BACK')
  return <BTSTView ticker="PETR4.SA" />
}
