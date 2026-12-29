// Browser voice notes are WebM/Opus (MediaRecorder cannot write OGG); WhatsApp shows a voice note only for mono OGG/Opus.
// webmOpusToOgg remuxes the Opus packets without re-encoding.

const MASTERS = new Set([0x18538067, 0x1f43b675, 0x1654ae6b, 0xae, 0xa0]) // Segment, Cluster, Tracks, TrackEntry, BlockGroup
const TRACK_NUMBER = 0xd7
const CODEC_ID = 0x86
const CODEC_PRIVATE = 0x63a2
const SIMPLE_BLOCK = 0xa3
const BLOCK = 0xa1

interface Track { number: number; codec: string; priv: Buffer | null }

function readId(b: Buffer, pos: number): { id: number; len: number } | null {
  const first = b[pos]
  if (first === undefined || first === 0) return null
  const len = Math.clz32(first) - 23
  if (len > 4 || pos + len > b.length) return null
  let id = 0
  for (let i = 0; i < len; i++) id = id * 256 + b[pos + i]
  return { id, len }
}

/** size -1 = unknown (all ones). */
function readSize(b: Buffer, pos: number): { size: number; len: number } | null {
  const first = b[pos]
  if (first === undefined || first === 0) return null
  const len = Math.clz32(first) - 23
  if (pos + len > b.length) return null
  let v = first & (0xff >> len)
  let ones = v === 0xff >> len
  for (let i = 1; i < len; i++) {
    v = v * 256 + b[pos + i]
    if (b[pos + i] !== 0xff) ones = false
  }
  return { size: ones ? -1 : v, len }
}

function uint(b: Buffer): number {
  let v = 0
  for (const x of b) v = v * 256 + x
  return v
}

/** Opus packets of the first A_OPUS track, in order, with its OpusHead; null on anything unexpected. */
function parseWebm(b: Buffer): { head: Buffer | null; packets: Buffer[] } | null {
  const tracks: Track[] = []
  const frames: Array<{ track: number; data: Buffer }> = []
  let cur: Track | null = null
  let pos = 0
  // Masters are entered in place (no size bookkeeping), so unknown-size Segments and Clusters need no special case.
  while (pos < b.length) {
    const id = readId(b, pos)
    if (!id) return null
    const sz = readSize(b, pos + id.len)
    if (!sz) return null
    const start = pos + id.len + sz.len
    if (MASTERS.has(id.id)) {
      if (id.id === 0xae) {
        cur = { number: -1, codec: '', priv: null }
        tracks.push(cur)
      }
      pos = start
      continue
    }
    if (sz.size < 0) return null
    const end = start + sz.size
    if (end > b.length) return null
    const data = b.subarray(start, end)
    if (id.id === TRACK_NUMBER && cur) cur.number = uint(data)
    else if (id.id === CODEC_ID && cur) cur.codec = data.toString('latin1')
    else if (id.id === CODEC_PRIVATE && cur) cur.priv = data
    else if (id.id === SIMPLE_BLOCK || id.id === BLOCK) {
      const tn = readSize(data, 0)
      if (!tn || data.length < tn.len + 3) return null
      if ((data[tn.len + 2] >> 1) & 3) return null // lacing
      frames.push({ track: tn.size, data: data.subarray(tn.len + 3) })
    }
    pos = end
  }
  const t = tracks.find(x => x.codec === 'A_OPUS')
  if (!t) return null
  const packets = frames.filter(f => f.track === t.number && f.data.length > 0).map(f => f.data)
  return packets.length ? { head: t.priv, packets } : null
}

let crcTable: Uint32Array | null = null
function oggCrc(b: Buffer): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256)
    for (let i = 0; i < 256; i++) {
      let r = i << 24
      for (let j = 0; j < 8; j++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1
      crcTable[i] = r >>> 0
    }
  }
  let crc = 0
  for (let i = 0; i < b.length; i++) crc = ((crc << 8) ^ crcTable[((crc >>> 24) ^ b[i]) & 0xff]) >>> 0
  return crc
}

/** 48 kHz samples in one Opus packet, from its TOC byte (RFC 6716 section 3.1). */
function packetSamples(p: Buffer): number {
  const toc = p[0]
  const config = toc >> 3
  const per = config < 12 ? [480, 960, 1920, 2880][config & 3] : config < 16 ? [480, 960][config & 1] : [120, 240, 480, 960][config & 3]
  const code = toc & 3
  const frames = code === 0 ? 1 : code === 3 ? (p[1] ?? 0) & 0x3f : 2
  return per * frames
}

function page(packets: Buffer[], flags: number, granule: number, serial: number, seq: number): Buffer {
  const segs: number[] = []
  for (const p of packets) {
    for (let n = p.length; ; n -= 255) {
      segs.push(Math.min(n, 255))
      if (n < 255) break
    }
  }
  const head = Buffer.alloc(27 + segs.length)
  head.write('OggS', 0, 'latin1')
  head[5] = flags
  head.writeBigUInt64LE(BigInt(granule), 6)
  head.writeUInt32LE(serial, 14)
  head.writeUInt32LE(seq, 18)
  head[26] = segs.length
  segs.forEach((s, i) => (head[27 + i] = s))
  const out = Buffer.concat([head, ...packets])
  out.writeUInt32LE(oggCrc(out), 22)
  return out
}

function opusHead(priv: Buffer | null): Buffer {
  if (priv && priv.length >= 19 && priv.subarray(0, 8).toString('latin1') === 'OpusHead') return priv
  const h = Buffer.alloc(19)
  h.write('OpusHead', 0, 'latin1')
  h[8] = 1
  h[9] = 1
  h.writeUInt16LE(312, 10)
  h.writeUInt32LE(48000, 12)
  return h
}

function opusTags(): Buffer {
  const vendor = Buffer.from('jeffi', 'latin1')
  const t = Buffer.alloc(8 + 4 + vendor.length + 4)
  t.write('OpusTags', 0, 'latin1')
  t.writeUInt32LE(vendor.length, 8)
  vendor.copy(t, 12)
  return t
}

/** WebM/Opus bytes as an OGG/Opus stream (same packets, no re-encode), with the channel count; null when it is not plain Opus WebM. */
export function webmOpusToOgg(bytes: Buffer): { bytes: Buffer; channels: number } | null {
  try {
    const parsed = parseWebm(bytes)
    if (!parsed) return null
    const head = opusHead(parsed.head)
    const channels = head[9]
    if (!channels) return null
    const serial = 0x6a656666
    const pages = [page([head], 2, 0, serial, 0), page([opusTags()], 0, 0, serial, 1)]
    const batches: Array<{ packets: Buffer[]; granule: number }> = []
    let granule = 0
    let batch: Buffer[] = []
    let segs = 0
    for (const p of parsed.packets) {
      const n = Math.floor(p.length / 255) + 1
      if (batch.length && (segs + n > 250 || batch.length >= 25)) {
        batches.push({ packets: batch, granule })
        batch = []
        segs = 0
      }
      batch.push(p)
      segs += n
      granule += packetSamples(p)
    }
    batches.push({ packets: batch, granule })
    batches.forEach((x, i) => pages.push(page(x.packets, i === batches.length - 1 ? 4 : 0, x.granule, serial, i + 2)))
    return { bytes: Buffer.concat(pages), channels }
  } catch {
    return null
  }
}

/** Channel count from the OpusHead of an OGG/Opus file; null when it is not one. */
export function oggOpusChannels(bytes: Buffer): number | null {
  if (bytes.length < 28 || bytes.subarray(0, 4).toString('latin1') !== 'OggS') return null
  const at = 27 + bytes[26]
  if (bytes.length < at + 10 || bytes.subarray(at, at + 8).toString('latin1') !== 'OpusHead') return null
  return bytes[at + 9] || null
}
