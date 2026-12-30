import { describe, it, expect } from 'vitest'
import { webmOpusToOgg, oggOpusChannels } from '@/lib/messaging/ogg-opus'

const vint = (n: number) => Buffer.from([0x80 | n]) // sizes under 127
const el = (id: number[], data: Buffer, unknown = false) => Buffer.concat([Buffer.from(id), unknown ? Buffer.from([0xff]) : vint(data.length), data])

function head(channels: number) {
  const h = Buffer.alloc(19)
  h.write('OpusHead', 0, 'latin1')
  h[8] = 1
  h[9] = channels
  h.writeUInt16LE(312, 10)
  h.writeUInt32LE(48000, 12)
  return h
}
// TOC 0xFC = config 31 (CELT 20 ms), code 0: one 960-sample frame
const pkt = (n: number) => Buffer.concat([Buffer.from([0xfc]), Buffer.alloc(n, 7)])
const block = (p: Buffer) => el([0xa3], Buffer.concat([Buffer.from([0x81, 0, 0, 0x80]), p]))

function webm(channels = 1, packets = [pkt(10), pkt(20), pkt(5)]) {
  const track = el([0xae], Buffer.concat([el([0xd7], Buffer.from([1])), el([0x83], Buffer.from([2])), el([0x86], Buffer.from('A_OPUS')), el([0x63, 0xa2], head(channels))]))
  const tracks = el([0x16, 0x54, 0xae, 0x6b], track)
  const cluster = el([0x1f, 0x43, 0xb6, 0x75], Buffer.concat(packets.map(block)), true)
  const ebml = el([0x1a, 0x45, 0xdf, 0xa3], el([0x42, 0x82], Buffer.from('webm')))
  return Buffer.concat([ebml, el([0x18, 0x53, 0x80, 0x67], Buffer.concat([tracks, cluster]), true)])
}

function pages(b: Buffer) {
  const out: Array<{ flags: number; granule: number; seq: number; data: Buffer; crcOk: boolean; whole: Buffer }> = []
  for (let pos = 0; pos < b.length; ) {
    const n = b[pos + 26]
    let size = 0
    for (let i = 0; i < n; i++) size += b[pos + 27 + i]
    const whole = Buffer.from(b.subarray(pos, pos + 27 + n + size))
    const crc = whole.readUInt32LE(22)
    whole.writeUInt32LE(0, 22)
    let c = 0
    for (const x of whole) {
      c ^= x << 24
      for (let j = 0; j < 8; j++) c = c & 0x80000000 ? (c << 1) ^ 0x04c11db7 : c << 1
    }
    out.push({ flags: b[pos + 5], granule: Number(b.readBigUInt64LE(pos + 6)), seq: b.readUInt32LE(pos + 18), data: b.subarray(pos + 27 + n, pos + 27 + n + size), crcOk: c >>> 0 === crc, whole })
    pos += 27 + n + size
  }
  return out
}

describe('webmOpusToOgg', () => {
  it('writes OpusHead, OpusTags and audio pages with valid CRCs, granules and flags', () => {
    const r = webmOpusToOgg(webm())!
    expect(r.channels).toBe(1)
    expect(r.bytes.subarray(0, 4).toString()).toBe('OggS')
    const ps = pages(r.bytes)
    expect(ps).toHaveLength(3)
    expect(ps.every(p => p.crcOk)).toBe(true)
    expect(ps.map(p => p.seq)).toEqual([0, 1, 2])
    expect(ps[0].flags).toBe(2)
    expect(ps[0].data.subarray(0, 8).toString()).toBe('OpusHead')
    expect(ps[1].data.subarray(0, 8).toString()).toBe('OpusTags')
    expect(ps[2].flags).toBe(4)
    expect(ps[2].granule).toBe(960 * 3)
    expect(ps[2].data.length).toBe(11 + 21 + 6)
  })

  it('reads the channel count from CodecPrivate', () => {
    expect(webmOpusToOgg(webm(2))!.channels).toBe(2)
  })

  it('splits many packets over several pages, the last one flagged EOS', () => {
    const r = webmOpusToOgg(webm(1, Array.from({ length: 60 }, () => pkt(30))))!
    const ps = pages(r.bytes)
    expect(ps.length).toBeGreaterThan(3)
    expect(ps.every(p => p.crcOk)).toBe(true)
    expect(ps.filter(p => p.flags === 4)).toHaveLength(1)
    expect(ps[ps.length - 1].granule).toBe(960 * 60)
  })

  it('returns null for malformed or non-opus input', () => {
    expect(webmOpusToOgg(Buffer.from('not a webm at all'))).toBeNull()
    expect(webmOpusToOgg(Buffer.alloc(0))).toBeNull()
    expect(webmOpusToOgg(webm().subarray(0, 40))).toBeNull()
  })
})

describe('oggOpusChannels', () => {
  it('reads OpusHead of an OGG and rejects anything else', () => {
    expect(oggOpusChannels(webmOpusToOgg(webm(2))!.bytes)).toBe(2)
    expect(oggOpusChannels(webmOpusToOgg(webm(1))!.bytes)).toBe(1)
    expect(oggOpusChannels(Buffer.from('RIFF....WAVE'))).toBeNull()
  })
})
