'use client'
import dynamic from 'next/dynamic'
const BtstChart = dynamic(() => import('./BtstChartImpl'), { ssr: false, loading: () => <div style={{ height: 420 }} /> })
export default BtstChart
