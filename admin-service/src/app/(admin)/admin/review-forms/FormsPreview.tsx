import { Star, Camera, Paperclip, Check } from 'lucide-react'
import { useStoreConfig } from '@/contexts/StoreConfigContext'

interface CustomField {
  id: string
  label: string
  type: 'text' | 'textarea' | 'image' | 'rating'
  required: boolean
}

interface Props {
  title: string
  description: string
  templateType: 'google_review' | 'product_feedback' | 'testimonial'
  googleReviewUrl: string
  couponId: string
  customFields: CustomField[]
  /** Editor-only stand-ins, in the staff member's language. */
  titleFallback?: string
  unnamedFieldLabel?: string
}

function StarPreview() {
  return (
    <div className="flex gap-1">
      {[1, 2, 3, 4, 5].map(s => (
        <Star key={s} className="w-5 h-5 text-gray-300" />
      ))}
    </div>
  )
}

// The rest is the public form's own wording: it stays English, like the page customers see.
export default function FormsPreview({
  title,
  description,
  templateType,
  googleReviewUrl,
  couponId,
  customFields,
  titleFallback = 'Form Title',
  unnamedFieldLabel = '(unnamed field)',
}: Props) {
  const storeConfig = useStoreConfig()
  const storeName = storeConfig.identity.name || 'Our Store'
  return (
    <div className="bg-gradient-to-br from-slate-50 to-blue-50 rounded-xl overflow-hidden border border-gray-200">
      <div style={{ background: '#1a3a4a' }} className="px-4 py-3 flex items-center justify-between">
        <span className="text-white font-bold text-sm">{storeName}</span>
        <span className="text-white/70 text-xs">Shop with us →</span>
      </div>

      <div className="p-4 space-y-4 max-h-[600px] overflow-y-auto">
        <div className="text-center">
          <h1 className="text-lg font-bold text-gray-800">{title || titleFallback}</h1>
          {description && <p className="text-gray-500 text-xs mt-1">{description}</p>}
        </div>

        {templateType === 'google_review' && (
          <div className="bg-white rounded-xl border border-gray-100 p-4 space-y-3">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-blue-500 text-white text-xs font-bold flex items-center justify-center">
                1
              </span>
              <div>
                <p className="font-semibold text-gray-800 text-sm">Leave us a Google review</p>
                <p className="text-xs text-gray-400">It takes less than a minute!</p>
              </div>
            </div>
            <div className="w-full py-2.5 bg-blue-500 text-white rounded-xl text-sm font-semibold text-center opacity-80 inline-flex items-center justify-center gap-1">
              Open Google Review Page {googleReviewUrl ? <Check className="w-3.5 h-3.5" /> : null}
            </div>
          </div>
        )}

        {templateType === 'product_feedback' && (
          <div className="bg-white rounded-xl border border-gray-100 p-4 space-y-3">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-purple-500 text-white text-xs font-bold flex items-center justify-center">
                1
              </span>
              <div>
                <p className="font-semibold text-gray-800 text-sm">How was your experience?</p>
                <p className="text-xs text-gray-400">Rate your recent purchase</p>
              </div>
            </div>
            <StarPreview />
          </div>
        )}

        {templateType === 'testimonial' && (
          <div className="bg-white rounded-xl border border-gray-100 p-4 space-y-3">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-indigo-500 text-white text-xs font-bold flex items-center justify-center">
                1
              </span>
              <div>
                <p className="font-semibold text-gray-800 text-sm">Share your story</p>
                <p className="text-xs text-gray-400">Tell us about your experience</p>
              </div>
            </div>
            <div className="w-full px-3 py-2 border border-gray-200 rounded-xl bg-gray-50 text-xs text-gray-400 h-16">
              Write your testimonial…
            </div>
          </div>
        )}

        <div className="bg-white rounded-xl border border-gray-100 p-4">
          <div className="flex items-center gap-2 mb-3">
            <span className="w-6 h-6 rounded-full bg-green-500 text-white text-xs font-bold flex items-center justify-center">
              {templateType === 'google_review' ? '2' : '1'}
            </span>
            <div>
              <p className="font-semibold text-gray-800 text-sm">
                {templateType === 'google_review' ? 'Submit your review screenshot' : 'Submit your details'}
              </p>
              <p className="text-xs text-gray-400">
                {couponId ? 'Get your discount coupon instantly' : "We'll verify your submission"}
              </p>
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <p className="text-xs font-medium text-gray-600 mb-1">Email Address *</p>
              <div className="w-full px-3 py-2 border border-gray-200 rounded-xl text-gray-400 text-xs bg-gray-50">
                you@example.com
              </div>
            </div>

            {templateType === 'google_review' && (
              <div>
                <p className="text-xs font-medium text-gray-600 mb-1">Screenshot of your review *</p>
                <div className="border-2 border-dashed border-gray-200 rounded-xl p-3 text-center">
                  <Camera className="w-6 h-6 mx-auto text-gray-400" />
                  <p className="text-xs text-gray-400">Tap to upload</p>
                </div>
              </div>
            )}

            {customFields.map(field => (
              <div key={field.id}>
                <p className="text-xs font-medium text-gray-600 mb-1">
                  {field.label || unnamedFieldLabel}
                  {field.required ? ' *' : ''}
                </p>
                {field.type === 'text' && (
                  <div className="w-full px-3 py-2 border border-gray-200 rounded-xl bg-gray-50 text-xs text-gray-400">
                    Text answer…
                  </div>
                )}
                {field.type === 'textarea' && (
                  <div className="w-full px-3 py-2 border border-gray-200 rounded-xl bg-gray-50 text-xs text-gray-400 h-14">
                    Long answer…
                  </div>
                )}
                {field.type === 'image' && (
                  <div className="border-2 border-dashed border-gray-200 rounded-xl p-3 text-center">
                    <Paperclip className="w-5 h-5 mx-auto text-gray-400" />
                    <p className="text-xs text-gray-400">Upload image</p>
                  </div>
                )}
                {field.type === 'rating' && <StarPreview />}
              </div>
            ))}

            <div className="w-full py-3 bg-green-500 text-white rounded-xl text-sm font-bold text-center opacity-80">
              Submit{couponId ? ' & Get Coupon' : ''}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
