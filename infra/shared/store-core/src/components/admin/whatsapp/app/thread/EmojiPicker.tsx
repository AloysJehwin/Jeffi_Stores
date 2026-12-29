'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'

export const QUICK_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🙏']

// i18n-keys: admin.customers.waThread.emoji.category.*
const CATEGORIES: Array<{ id: 'smileys' | 'gestures' | 'hearts' | 'objects' | 'food' | 'nature'; icon: string; emojis: string[] }> = [
  {
    id: 'smileys',
    icon: '😀',
    emojis: '😀 😃 😄 😁 😆 😅 🤣 😂 🙂 🙃 😉 😊 😇 🥰 😍 🤩 😘 😗 😚 😙 😋 😛 😜 🤪 😝 🤗 🤭 🤔 🤐 😐 😑 😶 😏 😒 🙄 😬 😌 😔 😪 😴 😷 🤒 🤕 🤢 🥵 🥶 😵 🤯 🤠 🥳 😎 🤓 😕 😟 🙁 😮 😯 😲 😳 🥺 😦 😧 😨 😰 😥 😢 😭 😱 😖 😣 😞 😓 😩 😫 🥱 😤 😡 😠 🤬'.split(' '),
  },
  {
    id: 'gestures',
    icon: '👍',
    emojis: '👍 👎 👌 ✌️ 🤞 🤟 🤘 🤙 👈 👉 👆 👇 ☝️ ✋ 🤚 🖐️ 🖖 👋 🤝 🙏 👏 🙌 👐 🤲 💪 🦾 ✍️ 💅 🙋 🙆 🙅 🤷 🤦 💁 🙇 🧏 👀 👁️ 👅 👄'.split(' '),
  },
  {
    id: 'hearts',
    icon: '❤️',
    emojis: '❤️ 🧡 💛 💚 💙 💜 🖤 🤍 🤎 💔 ❣️ 💕 💞 💓 💗 💖 💘 💝 💟 ✨ ⭐ 🌟 💫 🔥 💯 ✅ ❌ ❗ ❓ ⚠️ 🎉 🎊 🎁 🏆 🥇'.split(' '),
  },
  {
    id: 'objects',
    icon: '📦',
    emojis: '📦 🛍️ 🛒 💳 💰 💵 🧾 📄 📋 📌 📎 📱 ☎️ 💻 📷 🎥 🔔 🔑 🔒 🔧 🔨 🛠️ ⚙️ 🧰 🔌 💡 🚚 🚛 🏍️ 🚗 ✈️ 📍 🕐 ⏰ 📅 📝 ✏️ 📞 ✉️'.split(' '),
  },
  {
    id: 'food',
    icon: '☕',
    emojis: '☕ 🍵 🥤 🍔 🍕 🍟 🌮 🍜 🍛 🍚 🍞 🧀 🍎 🍌 🍇 🍉 🍓 🥭 🍰 🎂 🍫 🍬 🍪 🍿'.split(' '),
  },
  {
    id: 'nature',
    icon: '🌸',
    emojis: '🌸 🌹 🌻 🌼 🌷 🌿 🍀 🌳 🌴 🌞 🌙 ⭐ ☁️ 🌧️ ⚡ ❄️ 🌈 🐶 🐱 🐄 🐘 🦋 🐝'.split(' '),
  },
]

/** A small categorised emoji grid (no dependency). `onPick` gets the emoji; the caller decides when to close. */
export default function EmojiPicker({ onPick, className = '' }: { onPick: (emoji: string) => void; className?: string }) {
  const t = useTranslations('admin.customers')
  const [cat, setCat] = useState(CATEGORIES[0].id)
  const current = CATEGORIES.find(c => c.id === cat) ?? CATEGORIES[0]
  return (
    <div role="dialog" aria-label={t('waThread.emoji.picker')} className={`w-[18.5rem] max-w-[calc(100vw-2rem)] rounded-xl border border-border-default bg-surface-elevated shadow-xl overflow-hidden ${className}`}>
      <div role="tablist" aria-label={t('waThread.emoji.categories')} className="flex border-b border-border-default">
        {CATEGORIES.map(c => (
          <button
            key={c.id}
            type="button"
            role="tab"
            aria-selected={cat === c.id}
            aria-label={t(`waThread.emoji.category.${c.id}`)}
            title={t(`waThread.emoji.category.${c.id}`)}
            onClick={() => setCat(c.id)}
            className={`flex-1 h-9 max-md:h-control text-base ${cat === c.id ? 'bg-surface-secondary border-b-2 border-primary-500' : 'hover:bg-surface-secondary'}`}
          >
            {c.icon}
          </button>
        ))}
      </div>
      <div role="tabpanel" className="grid grid-cols-8 gap-0.5 p-2 h-44 overflow-y-auto content-start">
        {current.emojis.map(e => (
          <button key={e} type="button" onClick={() => onPick(e)} aria-label={e} className="h-control w-control rounded-md text-xl leading-none flex items-center justify-center hover:bg-surface-secondary">
            {e}
          </button>
        ))}
      </div>
    </div>
  )
}
