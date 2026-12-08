// As much of MessagePack as wordfreq's frequency files use: arrays, maps, strings, small integers, nil.

export function unpack(b: Uint8Array): unknown {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength), text = new TextDecoder()
  let at = 0
  const str = (n: number) => text.decode(b.subarray(at, at += n))
  const arr = (n: number) => Array.from({ length: n }, read)
  const map = (n: number) => Object.fromEntries(Array.from({ length: n }, () => [String(read()), read()]))
  function read(): unknown {
    const c = b[at++]
    if (c <= 0x7f) return c
    if (c >= 0xe0) return c - 256
    if (c >= 0xa0 && c <= 0xbf) return str(c & 0x1f)
    if (c >= 0x90 && c <= 0x9f) return arr(c & 0x0f)
    if (c >= 0x80 && c <= 0x8f) return map(c & 0x0f)
    switch (c) {
      case 0xc0: return null
      case 0xc2: return false
      case 0xc3: return true
      case 0xcc: return b[at++]
      case 0xcd: { const v = view.getUint16(at); at += 2; return v }
      case 0xce: { const v = view.getUint32(at); at += 4; return v }
      case 0xd9: return str(b[at++])
      case 0xda: { const n = view.getUint16(at); at += 2; return str(n) }
      case 0xdb: { const n = view.getUint32(at); at += 4; return str(n) }
      case 0xdc: { const n = view.getUint16(at); at += 2; return arr(n) }
      case 0xdd: { const n = view.getUint32(at); at += 4; return arr(n) }
      case 0xde: { const n = view.getUint16(at); at += 2; return map(n) }
      default: throw new Error(`msgpack: type 0x${c.toString(16)} at ${at - 1} is not handled`)
    }
  }
  return read()
}

/** wordfreq's "cB" format: a header, then one list of words per centibel: those in list i have frequency
 * 10^(−i/100). Returns each word's frequency, a share of all words in text. */
export function wordfreq(b: Uint8Array): Map<string, number> {
  const [head, ...lists] = unpack(b) as [{ format?: string; version?: number }, ...string[][]]
  if (head?.format !== 'cB' || head.version !== 1) throw new Error(`wordfreq: unexpected header ${JSON.stringify(head)}`)
  const out = new Map<string, number>()
  lists.forEach((words, i) => { for (const w of words) out.set(w, 10 ** (-i / 100)) })
  return out
}
