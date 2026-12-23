'use client'
import { tc } from '../lib/themeRuntime'
import { useEffect, useRef, useState } from 'react'
import { Image as ImageIcon, Link2, Smartphone } from 'lucide-react'
import { buildShareImage, isEwaveRoute, shareFileName, SHARE_FORMATS, type ShareFormat } from '../lib/ewaveShare'
import { buildChartShareImage, chartShareRoute, chartShareFileName } from '../lib/chartShare'
import { t } from '../lib/i18n'
import { currentRoute, trackShare } from '../lib/track'

/** toast curto no estilo do terminal (fora da captura) */
export function toast(msg: string, ms = 2200) {
  if (typeof document === 'undefined') return
  document.getElementById('qt-toast')?.remove()
  const el = document.createElement('div')
  el.id = 'qt-toast'
  el.setAttribute('role', 'status')
  el.setAttribute('data-capture-hide', '')
  el.className = 'fixed left-1/2 -translate-x-1/2 bottom-12 z-[90] px-3 py-1 bg-black border border-[#FFA028] text-[#FFA028] text-[12px] font-mono shadow-lg shadow-black/70'
  el.textContent = msg
  document.body.appendChild(el)
  window.setTimeout(() => el.remove(), ms)
}

const deepLink = () => `${window.location.origin}${window.location.pathname}${window.location.search}`

const fileName = () => {
  const r = currentRoute()
  const d = new Date()
  const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  return ['quant-terminal', r.functionCode, r.ticker.replace(/[^A-Z0-9.^-]/gi, ''), ymd].filter(Boolean).join('_') + '.png'
}

/** PNG da tela inteira (barras, tela da função com gráficos, rodapé), sem popovers/toast */
async function captureScreen(): Promise<Blob> {
  const { domToBlob } = await import('modern-screenshot')
  const root = document.documentElement
  // barras de rolagem viram "clássicas" dentro do SVG da captura e roubam espaço: esconde só durante a captura
  const st = document.createElement('style')
  st.textContent = '*{scrollbar-width:none!important}*::-webkit-scrollbar{display:none!important}'
  document.head.appendChild(st)
  // telas podem ter um layout próprio de captura (ex.: CAL recolhe o painel e tira os selos de status)
  root.classList.add('qt-capturing')
  await new Promise<void>(r => window.setTimeout(r, 300))
  const blob = await domToBlob(root, {
    scale: 2,
    backgroundColor: tc('#0b0c10'),
    width: root.clientWidth,
    height: Math.max(document.body.scrollHeight, window.innerHeight),
    filter: (n: Node) => !(n instanceof Element && n.hasAttribute('data-capture-hide')),
  }).finally(() => { st.remove(); root.classList.remove('qt-capturing') })
  if (!blob) throw new Error('empty capture')
  return blob
}

function download(blob: Blob, name = fileName()) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  document.body.appendChild(a); a.click(); a.remove()
  window.setTimeout(() => URL.revokeObjectURL(a.href), 4000)
}

export default function ShareMenu({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    const down = (e: MouseEvent) => {
      const el = e.target as HTMLElement
      if (ref.current && !ref.current.contains(el) && !el.closest('[data-share-toggle]')) onClose()
    }
    window.addEventListener('keydown', key); document.addEventListener('mousedown', down)
    return () => { window.removeEventListener('keydown', key); document.removeEventListener('mousedown', down) }
  }, [onClose])

  const copyLink = async () => {
    onClose()
    try { await navigator.clipboard.writeText(deepLink()); toast(t('share.copiedLink')) }
    catch { window.prompt(t('share.link'), deepLink()) }
    trackShare('link')
  }

  const copyImage = async () => {
    onClose()
    toast(t('share.working'), 8000)
    // espera o menu sair da tela antes de capturar (a Promise é criada já, dentro do gesto do usuário)
    const blobP = new Promise<void>(r => requestAnimationFrame(() => requestAnimationFrame(() => r()))).then(captureScreen)
    const CI = (window as any).ClipboardItem
    if (CI && navigator.clipboard?.write) {
      try {
        // Safari exige o ClipboardItem criado ainda no gesto do usuário (com a Promise)
        await navigator.clipboard.write([new CI({ 'image/png': blobP })])
        toast(t('share.copiedImage')); trackShare('image'); return
      } catch { /* cai no download */ }
    }
    try { download(await blobP); toast(t('share.downloaded'), 3500); trackShare('image_download') }
    catch { toast(t('share.failed')) }
  }

  const ewave = isEwaveRoute()
  const chartFn = !ewave && !!chartShareRoute()
  const cardFn = ewave || chartFn
  const buildCard = (f: ShareFormat) => ewave ? buildShareImage(f) : buildChartShareImage(f)
  const cardFileName = (f: ShareFormat) => ewave ? shareFileName(f) : chartShareFileName(f)
  const [fmt, setFmt] = useState<ShareFormat>('4x5')
  const [ready, setReady] = useState<{ blob: Blob; fmt: ShareFormat } | null>(null)
  const mobile = typeof window !== 'undefined' && window.matchMedia('(max-width: 1023px)').matches
  const canNativeShare = (blob: Blob) => {
    try { const n = navigator as any; if (!mobile || !n.share || !n.canShare) return false
      return n.canShare({ files: [new File([blob], cardFileName(fmt), { type: 'image/png' })] }) } catch { return false }
  }
  const shareImage = async (f: ShareFormat) => {
    setFmt(f)
    toast(t('share.working'), 15000)
    const blobP = new Promise<void>(r => requestAnimationFrame(() => requestAnimationFrame(() => r()))).then(() => buildCard(f))
    // celular com compartilhamento nativo: gera antes e pede um toque em "Compartilhar" (o gesto do usuário expira durante a geração)
    if (mobile && (navigator as any).share) {
      try { const blob = await blobP; if (canNativeShare(blob)) { setReady({ blob, fmt: f }); toast(t('share.ready'), 4000); return } }
      catch { toast(t('share.failed')); onClose(); return }
    }
    onClose()
    const CI = (window as any).ClipboardItem
    if (CI && navigator.clipboard?.write) {
      try {
        await navigator.clipboard.write([new CI({ 'image/png': blobP })])
        toast(t('share.copiedImage')); trackShare('image'); return
      } catch { /* cai no download */ }
    }
    try { download(await blobP, cardFileName(f)); toast(t('share.downloaded'), 3500); trackShare('image_download') }
    catch { toast(t('share.failed')) }
  }
  const nativeShare = async () => {
    if (!ready) return
    try {
      await (navigator as any).share({ files: [new File([ready.blob], cardFileName(ready.fmt), { type: 'image/png' })] })
      trackShare('image')
    } catch { /* cancelado pelo usuário */ }
    setReady(null); onClose()
  }
  const saveReady = () => {
    if (!ready) return
    download(ready.blob, cardFileName(ready.fmt)); toast(t('share.saved'), 3000); trackShare('image_download')
    setReady(null); onClose()
  }

  const item = 'w-full flex items-center gap-2 px-3 py-1.5 text-left text-[12px] text-slate-100 hover:bg-[#1a1205] hover:text-[#FFA028] focus:outline-none focus-visible:bg-[#1a1205]'
  return (
    <div ref={ref} id="qt-share" role="menu" aria-label={t('share.title')} data-capture-hide=""
      className="absolute right-2 top-full mt-1 z-[70] w-[220px] bg-black border border-[#FFA028] shadow-xl shadow-black/70 font-mono">
      <div className="bg-[#FFA028] text-black px-2 py-1 text-[12px] font-bold tracking-wider uppercase">{t('share.title')}</div>
      <button type="button" role="menuitem" className={item} onClick={copyLink}><Link2 className="w-4 h-4 text-[#FFA028]" aria-hidden />{t('share.link')}</button>
      <button type="button" role="menuitem" className={item} onClick={copyImage}><ImageIcon className="w-4 h-4 text-[#FFA028]" aria-hidden />{t('share.image')}</button>
      {cardFn && !ready && <>
        <div className="px-3 pt-1.5 pb-0.5 text-[11px] uppercase tracking-wider border-t flex items-center gap-2" style={{ borderColor: '#3a2a10', color: '#FFA028' }}><Smartphone className="w-3.5 h-3.5" aria-hidden />{t('share.ewave')}</div>
        <div className="flex gap-1 px-3 pb-2 pt-1" role="group" aria-label={t('share.ewave')}>
          {SHARE_FORMATS.map(f => (
            <button key={f.id} type="button" role="menuitem" data-share-format={f.id} title={f.id === '4x5' ? t('share.ewave45') : f.id === '1x1' ? t('share.ewave11') : t('share.ewave169')}
              className="flex-1 px-1 py-1 text-[12px] border border-[#3a3a3a] text-slate-100 hover:border-[#FFA028] hover:text-[#FFA028] focus:outline-none focus-visible:border-[#FFA028]" onClick={() => shareImage(f.id)}>{f.label}</button>))}
        </div>
      </>}
      {cardFn && ready && <div className="border-t px-3 py-2 flex flex-col gap-1" style={{ borderColor: '#3a2a10' }} data-share-ready>
        <button type="button" className="w-full px-2 py-1.5 text-[12px] border border-[#FFA028] text-[#FFA028] hover:bg-[#1a1205]" onClick={nativeShare}>{t('share.shareNow')} ({ready.fmt.replace('x', ':')})</button>
        <button type="button" className="w-full px-2 py-1.5 text-[12px] border border-[#3a3a3a] text-slate-100 hover:border-[#FFA028]" onClick={saveReady}>{t('share.savePng')}</button>
      </div>}
    </div>
  )
}
