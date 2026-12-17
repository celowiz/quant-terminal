'use client'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { decodeParam, encodeParam, hasParam, mergeSearch, type Codec } from '../lib/urlState.mjs'

export type { Codec } from '../lib/urlState.mjs'
export * as Q from '../lib/urlState.mjs'

const useIso = typeof window === 'undefined' ? useEffect : useLayoutEffect
/** useLayoutEffect no cliente (aplica o estado da URL antes da 1ª pintura), useEffect no export estático */
export const useIsoLayoutEffect = useIso

/** grava parâmetros na URL atual sem recarregar e sem criar entradas no histórico (null remove) */
export function writeUrlParams(updates: Record<string, string | null | undefined>) {
  if (typeof window === 'undefined') return
  try {
    const { pathname, search, hash } = window.location
    const next = mergeSearch(search, updates)
    if (next === search || (next === '' && search === '?')) return
    window.history.replaceState(window.history.state, '', pathname + next + hash)
  } catch { /* history indisponível */ }
}

/** lê um parâmetro da URL atual (cliente) */
export function readUrlParam<T>(key: string, codec: Codec<T>, def: T): T {
  if (typeof window === 'undefined') return def
  return decodeParam(window.location.search, key, codec, def)
}

/**
 * useState espelhado na URL (link compartilhável). A URL é a fonte da verdade: no carregamento o parâmetro válido
 * vence; sem parâmetro, usa a preferência salva (opts.store, localStorage) e depois o padrão. Só ações do usuário
 * (o setter) gravam na URL; valores iguais ao padrão são omitidos para manter o link curto.
 * O HTML estático usa sempre o padrão; o valor da URL entra antes da primeira pintura (layout effect).
 */
export function useUrlState<T>(key: string, def: T, codec: Codec<T>, opts?: { store?: string }): [T, (v: T | ((p: T) => T)) => void, (v: T) => void] {
  const [v, setV] = useState<T>(def)
  const ref = useRef(v)
  ref.current = v
  const defRef = useRef(def)
  defRef.current = def
  const store = opts?.store
  useIso(() => {
    const search = window.location.search
    if (hasParam(search, key, codec)) {
      const x = decodeParam(search, key, codec, def)
      ref.current = x
      setV(x)
      return
    }
    if (store) {
      try {
        const raw = window.localStorage.getItem(store)
        const x = raw == null ? undefined : codec.dec(raw)
        if (x !== undefined) { ref.current = x; setV(x) }
      } catch { /* sem armazenamento */ }
    }
  }, [key])
  const set = useCallback((u: T | ((p: T) => T)) => {
    const next = typeof u === 'function' ? (u as (p: T) => T)(ref.current) : u
    ref.current = next
    setV(next)
    writeUrlParams({ [key]: encodeParam(codec, next, defRef.current) })
    if (store) { try { window.localStorage.setItem(store, codec.enc(next)) } catch { /* modo privado */ } }
  }, [key, store])
  /** muda só o estado, sem gravar na URL (valores derivados automaticamente, ex.: completar com pares) */
  const setSilent = useCallback((x: T) => { ref.current = x; setV(x) }, [])
  return [v, set, setSilent]
}
