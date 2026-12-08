// Downloads: each source once, into data/raw, by curl (which follows the system's proxy settings).
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { gunzipSync } from 'node:zlib'

export type Source = { url: string; file: string; name?: string; home?: string; licence?: string }
export type Locked = { file: string; bytes: number; sha256: string }

/** Fetch what is not there yet. A file is known by its name, so a new version of a source goes under a new name. */
export function fetchAll(sources: Record<string, Source>, dir: string): Record<string, Locked> {
  mkdirSync(dir, { recursive: true })
  const lock: Record<string, Locked> = {}
  for (const [key, s] of Object.entries(sources)) {
    const to = path.join(dir, s.file)
    if (!existsSync(to) || statSync(to).size === 0) {
      console.log(`  fetching ${s.file}`)
      execFileSync('curl', ['-fsSL', '--retry', '3', '--max-time', '900', '-o', to, s.url], { stdio: ['ignore', 'inherit', 'inherit'] })
    }
    const data = readFileSync(to)
    lock[key] = { file: s.file, bytes: data.length, sha256: createHash('sha256').update(data).digest('hex') }
  }
  return lock
}

/** The one file inside a .tgz, as text. */
export function untarOne(file: string): string {
  const tar = gunzipSync(readFileSync(file), { maxOutputLength: 1 << 30 })
  const size = parseInt(tar.subarray(124, 136).toString('latin1').replace(/\0.*$/, '').trim(), 8)
  if (!Number.isFinite(size)) throw new Error(`not a tar file: ${file}`)
  return tar.subarray(512, 512 + size).toString('utf8')
}

/** A gzipped file, as bytes. */
export const gunzip = (file: string) => gunzipSync(readFileSync(file), { maxOutputLength: 1 << 30 })

/** A .bz2 file, as text: Node has no bzip2, the system does. */
export const bunzip = (file: string) => execFileSync('bzip2', ['-dc', file], { maxBuffer: 1 << 30 }).toString('utf8')

/** A simple CSV: quoted fields with doubled quotes, no line breaks inside fields. The first row names the columns. */
export function csv(text: string): Record<string, string>[] {
  const rows = text.replace(/^﻿/, '').split(/\r?\n/).filter(l => l.length).map(line => {
    const out: string[] = []
    let cur = '', quoted = false
    for (let i = 0; i < line.length; i++) {
      const c = line[i]
      if (quoted) {
        if (c === '"' && line[i + 1] === '"') { cur += '"'; i++ }
        else if (c === '"') quoted = false
        else cur += c
      } else if (c === '"') quoted = true
      else if (c === ',') { out.push(cur); cur = '' }
      else cur += c
    }
    out.push(cur)
    return out
  })
  const [head, ...body] = rows
  return body.map(r => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])))
}
