'use client'
import dynamic from 'next/dynamic'
export type { HypeChartProps } from './HypeChartImpl'
const HypeChart = dynamic(() => import('./HypeChartImpl'), {
  ssr: false,
  loading: () => <div className="w-full h-full min-h-[220px]" />,
})
export default HypeChart
