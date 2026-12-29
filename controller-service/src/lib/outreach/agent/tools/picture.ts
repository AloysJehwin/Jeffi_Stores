import { z } from 'zod'
import type { PictureUse, PlaceError } from '../../site-picture'
import type { ToolDef } from '../types'
import { str } from './common'

// A picture they sent in the WhatsApp chat, put on their website (site-picture.ts, loaded on use: it pulls in the Drive
// and the Showcase builder). Other files stay kept for the team.

const PICTURE_USES = ['logo', 'photo', 'work'] as const satisfies readonly PictureUse[]

const NOTE: Record<PlaceError, string> = {
  no_site: 'Their website is not started yet. The picture is kept; say it goes on once the website is made.',
  site_claimed: 'The website is theirs now and they change it in their own account. The picture is kept; say the team will look at it.',
  no_picture: 'No picture from them was found. Ask them to send it here in this chat.',
  picture_not_kept: 'The newest picture they sent could not be saved. Ask them to send it once more in this chat.',
  not_a_picture: 'That file is not a photo (JPEG, PNG or WebP). Ask them to send it as a photo.',
  too_large: 'That picture is too large. Ask them to send a smaller one.',
  not_saved: 'The picture could not be put on the website. Say the team will put it on.',
  not_shown: 'The picture is kept with their website, but the page does not show it yet: never say it is on the website. The page shows photos of their work once it has three, so ask for more of those; for a logo or an opening photo say the team will look at it.',
}

const PLACED: Record<PictureUse, string> = {
  logo: 'The picture is on their website as the logo.',
  photo: 'The picture is on their website as the opening photo.',
  work: 'The picture is on their website as a photo of their work.',
}

const usePictureArgs = z.object({
  as: z.enum(PICTURE_USES),
  file: z.string().trim().max(300).optional(),
  caption: z.string().trim().max(200).optional(),
})
export const usePicture: ToolDef<typeof usePictureArgs> = {
  name: 'usePicture',
  description:
    'Put a picture they sent in this chat on their website: as the logo, as the opening photo, or with their work. Leave file empty for the newest picture they sent, or pass the link the chat shows with it ("kept at ..."). Only photos go on the website; a PDF, video or voice note stays kept for the team. Never say it is on the website unless the tool returned ok.',
  channels: ['whatsapp'],
  effect: 'write',
  args: usePictureArgs,
  inputSchema: {
    type: 'object',
    properties: {
      as: { type: 'string', enum: [...PICTURE_USES], description: 'logo for their logo, photo for the opening photo, work for a photo of their work or products' },
      file: str('the link the chat shows with the picture ("kept at ..."); empty for the newest picture they sent', 300),
      caption: str('a few words for the picture, from what they said', 200),
    },
    required: ['as'],
  },
  async run({ contact }, a) {
    const { placeSentPicture } = await import('../../site-picture')
    const r = await placeSentPicture(contact, { as: a.as, file: a.file, caption: a.caption })
    if (!r.ok) return { ok: false, error: r.error, data: { note: NOTE[r.error] }, detail: { reason: r.error } }
    return { ok: true, data: { placed: r.as, note: PLACED[r.as] }, detail: { as: r.as, fileId: r.fileId } }
  },
}
