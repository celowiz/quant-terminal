'use client'
import { POPTView } from '@/views/fn/popt'
import { usePageTitle } from '@/hooks/usePageTitle'

export default function Page() {
  usePageTitle('POPT')
  return <POPTView />
}
