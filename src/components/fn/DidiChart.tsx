'use client'
import dynamic from 'next/dynamic'
const DidiChart = dynamic(() => import('./DidiChartImpl'), { ssr: false, loading: () => <div style={{ height: 420 }} /> })
export default DidiChart
