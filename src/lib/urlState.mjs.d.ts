export type Codec<T> = { dec(raw: string): T | undefined; enc(v: T): string }
export type Win = { a: string; b: string }
export function isISODate(s: unknown): boolean
export function oneOf<T extends string>(allowed: readonly T[]): Codec<T>
export function numOf<T extends number>(allowed: readonly T[]): Codec<T>
export function int(min?: number, max?: number): Codec<number>
export function num(min?: number, max?: number): Codec<number>
export const bool: Codec<boolean>
export function text(re?: RegExp): Codec<string>
export const date: Codec<string>
export const range: Codec<Win | null>
export function list<T>(item: Codec<T>, max?: number, min?: number): Codec<T[]>
export function opt<T>(c: Codec<T>): Codec<T | null>
export function decodeParam<T>(search: string, key: string, codec: Codec<T>, def: T): T
export function hasParam<T>(search: string, key: string, codec: Codec<T>): boolean
export function encodeParam<T>(codec: Codec<T>, value: T, def: T): string | null
export function mergeSearch(search: string, updates: Record<string, string | null | undefined>): string
export function flags<K extends string>(keys: readonly K[]): Codec<Record<K, boolean>>
export function rec(keys: readonly string[]): Codec<Record<string, number | boolean>>
