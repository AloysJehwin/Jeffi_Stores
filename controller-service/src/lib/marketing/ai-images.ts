import type { AiMediaApi } from '@/components/admin/ai/AiMediaButton'
import { controllerEnrichEndpoint } from '@/components/admin/AIEnrichButton'
import type { ChipPreset } from '@/components/admin/ai/PresetChipRow'

// AI images for ecom's own ads (Marketing > Google Ads, Meta Ads): the store admin's image popup on the controller's
// routes, with sample prompts about ecom's customers (Indian shop owners and sellers) rather than a product shot.
// The scenario names reuse the store presets' translated labels.

export const ECOM_AI_IMAGE_API: AiMediaApi = {
  image: '/api/controller/marketing/ai/image',
  price: null,
  enrich: controllerEnrichEndpoint('marketing'),
}

const SCREEN = 'its screen showing clean, colourful interface blocks and simple charts with no legible words'

export const ECOM_AD_IMAGE_PROMPT = `A proud Indian small-business owner in a bright, tidy shop holding a phone, ${SCREEN}, a new-order moment that feels like success, warm natural light, the person and phone in sharp focus`

export const ECOM_AD_IMAGE_PRESETS: ChipPreset[] = [
  { kind: 'image', feature: 'ads_image', scenario: 'performance_square',
    prompt: `Square Google ad photo: a smiling Indian shopkeeper behind a neat, well-stocked counter of a modern kirana or boutique, holding up a phone ${SCREEN} as a new order arrives. Bright high-key daylight with a soft rim light, warm whites and one confident teal accent, the person on the left third, open calm space on the right for a headline, 85mm look with a softly blurred shop behind.` },
  { kind: 'image', feature: 'ads_image', scenario: 'landscape_display',
    prompt: `Wide 1.91:1 display ad: a young Indian entrepreneur at a clean wooden desk beside a window, a laptop ${SCREEN}, a few kraft-paper parcels with shipping labels stacked neatly beside it, a cup of chai. Soft morning light, calm premium mood, the desk scene on the right third and a quiet, uncluttered left side for the headline, shallow depth of field.` },
  { kind: 'image', feature: 'ads_image', scenario: 'portrait_lifestyle',
    prompt: `Vertical 4:5 lifestyle ad: an Indian woman running her own online business from a bright home studio, packing an order into a branded box while her phone beside her lights up ${SCREEN}. Golden-hour window light, genuine smile, cosy and aspirational, product boxes and tissue paper as props, clean space at the top for a headline.` },
  { kind: 'image', feature: 'ads_image', scenario: 'benefit_closeup',
    prompt: `Close-up ad image: a shop owner's hands holding a phone over a shop counter, ${SCREEN}, a neatly printed bill and a card machine softly blurred beside it. Crisp side light that makes the phone glow, deep clean background, sense of order and control, premium and trustworthy.` },
  { kind: 'image', feature: 'meta_ads_image', scenario: 'feed_lifestyle',
    prompt: `4:5 Instagram feed ad: a cheerful Indian boutique owner in her shop surrounded by colourful clothes on rails, checking new orders on her phone ${SCREEN}. Warm natural window light, rich but believable colours, the owner and phone in the upper two thirds and in sharp focus, soft background, room for a caption.` },
  { kind: 'image', feature: 'meta_ads_image', scenario: 'story_vertical',
    prompt: `Full-screen 9:16 Stories ad: a phone held up close to the camera in a busy, softly blurred Indian market street at dusk, ${SCREEN}, string lights glowing behind. Vibrant, energetic and aspirational, the phone filling the middle of the frame, the top 15% and bottom 20% kept clear for the interface.` },
  { kind: 'image', feature: 'meta_ads_image', scenario: 'ugc_style',
    prompt: `Creator-style phone photo as if taken by a real shop owner: a selfie-angle shot of a smiling Indian seller in their small shop giving a thumbs-up, the phone in the other hand ${SCREEN}. Natural daylight, candid framing, honest and relatable, blends into the feed.` },
  { kind: 'image', feature: 'meta_ads_image', scenario: 'carousel_slide',
    prompt: `Carousel-ready 1:1 slide: a tidy flat lay on a warm pastel background of a phone ${SCREEN}, a few kraft parcels with shipping labels, a printed bill and a small potted plant. Soft even studio light, gentle shadows, balanced spacing, consistent framing so several slides line up.` },
]
