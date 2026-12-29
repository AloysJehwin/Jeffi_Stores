import { describe, it, expect } from 'vitest'
import {
  contactsFromCloud,
  locationFromCloud,
  locationFromTwilio,
  mediaFieldsOf,
  mediaKindOf,
  mediaLines,
  mediaRefsFromCloud,
  mediaRefsFromTeam,
  mediaRefsFromTwilio,
  notKept,
  replyMediaFields,
  type ReplyMedia,
} from '@controller/lib/outreach/reply-media'

const cloud = (m: Record<string, unknown>) => ({ id: 'wamid.1', from: '15550001111', timestamp: '1', ...m }) as any
const URL1 = '/api/admin/ecom/outreach/contacts/c1/media/11111111-1111-1111-1111-111111111111'
const kept: ReplyMedia = { kind: 'image', mime: 'image/jpeg', url: URL1, name: 'photo-1.jpg', caption: 'our logo', size: 2048, kept: true, fileId: 'f1' }
const lost = notKept({ kind: 'voice', mime: 'audio/ogg', ref: 'A1' }, 'download timed out')

describe('mediaKindOf', () => {
  it('reads the kind from the mime type; stickers and voice notes by their WhatsApp formats', () => {
    expect(mediaKindOf('image/jpeg')).toBe('image')
    expect(mediaKindOf('image/webp')).toBe('sticker')
    expect(mediaKindOf('video/mp4')).toBe('video')
    expect(mediaKindOf('audio/ogg; codecs=opus')).toBe('voice')
    expect(mediaKindOf('audio/mpeg')).toBe('audio')
    expect(mediaKindOf('audio/ogg', 'audio')).toBe('audio')
    expect(mediaKindOf('application/pdf')).toBe('document')
    expect(mediaKindOf('text/vcard')).toBe('document')
  })
})

describe('mediaRefsFromCloud', () => {
  it('passes the one file with its id, mime and caption or file name', () => {
    expect(mediaRefsFromCloud(cloud({ type: 'image', image: { id: 'M1', mime_type: 'image/jpeg', caption: ' our logo ' } }))).toEqual([{ kind: 'image', mime: 'image/jpeg', ref: 'M1', caption: 'our logo' }])
    expect(mediaRefsFromCloud(cloud({ type: 'video', video: { id: 'M2', mime_type: 'video/mp4' } }))).toEqual([{ kind: 'video', mime: 'video/mp4', ref: 'M2' }])
    expect(mediaRefsFromCloud(cloud({ type: 'document', document: { id: 'M3', mime_type: 'application/pdf', filename: 'menu.pdf' } }))).toEqual([{ kind: 'document', mime: 'application/pdf', ref: 'M3', name: 'menu.pdf' }])
    expect(mediaRefsFromCloud(cloud({ type: 'sticker', sticker: { id: 'M4', mime_type: 'image/webp' } }))).toEqual([{ kind: 'sticker', mime: 'image/webp', ref: 'M4' }])
    expect(mediaRefsFromCloud(cloud({ type: 'text', text: { body: 'hi' } }))).toEqual([])
  })

  it('tells a voice note from an audio file by the voice flag, else by ogg/opus', () => {
    expect(mediaRefsFromCloud(cloud({ type: 'audio', audio: { id: 'A1', mime_type: 'audio/ogg; codecs=opus', voice: true } }))[0].kind).toBe('voice')
    expect(mediaRefsFromCloud(cloud({ type: 'audio', audio: { id: 'A2', mime_type: 'audio/ogg', voice: false } }))[0].kind).toBe('audio')
    expect(mediaRefsFromCloud(cloud({ type: 'audio', audio: { id: 'A3', mime_type: 'audio/ogg; codecs=opus' } }))).toEqual([{ kind: 'voice', mime: 'audio/ogg', ref: 'A3' }])
    expect(mediaRefsFromCloud(cloud({ type: 'audio', audio: { id: 'A4', mime_type: 'audio/mpeg' } }))[0].kind).toBe('audio')
  })

  it('a shared place and contact cards come through as data', () => {
    expect(locationFromCloud(cloud({ type: 'location', location: { latitude: 13.08, longitude: 80.27, name: 'Test Bakery', address: '1 Main Road' } }))).toEqual({ lat: 13.08, lng: 80.27, name: 'Test Bakery', address: '1 Main Road' })
    expect(locationFromCloud(cloud({ type: 'text' }))).toBeNull()
    expect(contactsFromCloud(cloud({ type: 'contacts', contacts: [{ name: { formatted_name: 'Test Person' }, phones: [{ phone: '+1 555 000 1111' }, { wa_id: '15550002222' }] }] }))).toEqual([
      { name: 'Test Person', phones: ['+1 555 000 1111', '15550002222'] },
    ])
  })
})

describe('Twilio and the team number', () => {
  it('reads every https MediaUrlN with its type, up to NumMedia', () => {
    const p = {
      NumMedia: '3',
      MediaUrl0: 'https://api.twilio.com/m/1',
      MediaContentType0: 'image/jpeg',
      MediaUrl1: 'https://api.twilio.com/m/2',
      MediaContentType1: 'audio/ogg',
      MediaUrl2: 'http://insecure.test/m/3',
      MediaContentType2: 'application/pdf',
    }
    expect(mediaRefsFromTwilio(p)).toEqual([
      { kind: 'image', mime: 'image/jpeg', ref: 'https://api.twilio.com/m/1' },
      { kind: 'voice', mime: 'audio/ogg', ref: 'https://api.twilio.com/m/2' },
    ])
    expect(mediaRefsFromTwilio({ NumMedia: '0' })).toEqual([])
  })

  it('a shared place from Latitude and Longitude', () => {
    expect(locationFromTwilio({ Latitude: '13.08', Longitude: '80.27', Label: 'Test Bakery', Address: '1 Main Road' })).toEqual({ lat: 13.08, lng: 80.27, name: 'Test Bakery', address: '1 Main Road' })
    expect(locationFromTwilio({ Body: 'hi' })).toBeNull()
  })

  it('the team inbox items keep their kinds; audio is a voice note or an audio file by its format', () => {
    expect(
      mediaRefsFromTeam([
        { ref: 'M1', mime: 'image/jpeg', kind: 'image' },
        { ref: 'M2', mime: 'application/pdf', filename: 'menu.pdf', kind: 'document' },
        { ref: 'M3', mime: 'audio/ogg; codecs=opus', kind: 'audio' },
        { ref: 'M4', mime: 'audio/mpeg', kind: 'audio' },
        { ref: 'M5', mime: 'image/webp', kind: 'sticker' },
        { ref: '', mime: 'image/jpeg', kind: 'image' },
      ])
    ).toEqual([
      { kind: 'image', mime: 'image/jpeg', ref: 'M1' },
      { kind: 'document', mime: 'application/pdf', ref: 'M2', name: 'menu.pdf' },
      { kind: 'voice', mime: 'audio/ogg', ref: 'M3' },
      { kind: 'audio', mime: 'audio/mpeg', ref: 'M4' },
      { kind: 'sticker', mime: 'image/webp', ref: 'M5' },
    ])
  })
})

describe('replyMediaFields and mediaFieldsOf', () => {
  it('every file, the first one’s link and kind; a file not kept says so', () => {
    expect(replyMediaFields([kept, lost])).toEqual({
      media: [
        { kind: 'image', mime: 'image/jpeg', url: URL1, name: 'photo-1.jpg', caption: 'our logo', size: 2048 },
        { kind: 'voice', mime: 'audio/ogg', url: '', kept: false, error: 'download timed out' },
      ],
      mediaUrl: URL1,
      mediaKind: 'image',
    })
    expect(replyMediaFields([])).toEqual({ media: [], mediaUrl: '', mediaKind: '' })
  })

  it('a place or contact card rides along only when there is one, and a waiting step reads it all back', () => {
    const place = { lat: 13.08, lng: 80.27, name: 'Test Bakery' }
    const fields = replyMediaFields([], { location: place, contacts: [{ name: 'Test Person', phones: ['+1 555 000 1111'] }] })
    expect(fields).toMatchObject({ location: place, contacts: [{ name: 'Test Person' }] })
    expect(mediaFieldsOf({ text: 'hi', ...fields })).toEqual({ media: [], mediaUrl: '', mediaKind: '', location: place, contacts: fields.contacts })
    expect(mediaFieldsOf({ text: 'hi' })).toEqual({ media: [], mediaUrl: '', mediaKind: '' })
  })
})

describe('mediaLines', () => {
  it('names each file and where it is kept, or why it was not', () => {
    expect(mediaLines([kept, lost])).toEqual([`[photo: photo-1.jpg, kept at ${URL1}]`, '[voice note, not kept: download timed out]'])
  })

  it('adds a place once (not when the words already give it) and each contact card', () => {
    const place = { lat: 13.08, lng: 80.27, name: 'Test Bakery', address: '1 Main Road' }
    expect(mediaLines([], { location: place })).toEqual(['[location: Test Bakery · 1 Main Road · 13.08,80.27]'])
    expect(mediaLines([], { location: place }, 'Test Bakery · 1 Main Road · 13.08,80.27')).toEqual([])
    expect(mediaLines([], { contacts: [{ name: 'Test Person', phones: ['+1 555 000 1111'] }] })).toEqual(['[contact card: Test Person +1 555 000 1111]'])
  })
})
