'use client'

import { useState } from 'react'

export const QUICK_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🙏']

const CATEGORIES: Array<{ id: string; label: string; icon: string; emojis: string[] }> = [
  {
    id: 'smileys',
    label: 'Smileys',
    icon: '😀',
    emojis: '😀 😃 😄 😁 😆 😅 🤣 😂 🙂 🙃 😉 😊 😇 🥰 😍 🤩 😘 😗 😚 😙 😋 😛 😜 🤪 😝 🤗 🤭 🤔 🤐 😐 😑 😶 😏 😒 🙄 😬 😌 😔 😪 😴 😷 🤒 🤕 🤢 🥵 🥶 😵 🤯 🤠 🥳 😎 🤓 😕 😟 🙁 😮 😯 😲 😳 🥺 😦 😧 😨 😰 😥 😢 😭 😱 😖 😣 😞 😓 😩 😫 🥱 😤 😡 😠 🤬'.split(' '),
  },
  {
    id: 'gestures',
    label: 'People',
    icon: '👍',
    emojis: '👍 👎 👌 ✌️ 🤞 🤟 🤘 🤙 👈 👉 👆 👇 ☝️ ✋ 🤚 🖐️ 🖖 👋 🤝 🙏 👏 🙌 👐 🤲 💪 🦾 ✍️ 💅 🙋 🙆 🙅 🤷 🤦 💁 🙇 🧏 👀 👁️ 👅 👄'.split(' '),
  },
  {
    id: 'hearts',
    label: 'Hearts',
    icon: '❤️',
    emojis: '❤️ 🧡 💛 💚 💙 💜 🖤 🤍 🤎 💔 ❣️ 💕 💞 💓 💗 💖 💘 💝 💟 ✨ ⭐ 🌟 💫 🔥 💯 ✅ ❌ ❗ ❓ ⚠️ 🎉 🎊 🎁 🏆 🥇'.split(' '),
  },
  {
    id: 'objects',
    label: 'Objects',
    icon: '📦',
    emojis: '📦 🛍️ 🛒 💳 💰 💵 🧾 📄 📋 📌 📎 📱 ☎️ 💻 📷 🎥 🔔 🔑 🔒 🔧 🔨 🛠️ ⚙️ 🧰 🔌 💡 🚚 🚛 🏍️ 🚗 ✈️ 📍 🕐 ⏰ 📅 📝 ✏️ 📞 ✉️'.split(' '),
  },
  {
    id: 'food',
    label: 'Food',
    icon: '☕',
    emojis: '☕ 🍵 🥤 🍔 🍕 🍟 🌮 🍜 🍛 🍚 🍞 🧀 🍎 🍌 🍇 🍉 🍓 🥭 🍰 🎂 🍫 🍬 🍪 🍿'.split(' '),
  },
  {
    id: 'nature',
    label: 'Nature',
    icon: '🌸',
    emojis: '🌸 🌹 🌻 🌼 🌷 🌿 🍀 🌳 🌴 🌞 🌙 ⭐ ☁️ 🌧️ ⚡ ❄️ 🌈 🐶 🐱 🐄 🐘 🦋 🐝'.split(' '),
  },
]

/** A small categorised emoji grid (no dependency). `onPick` gets the emoji; the caller decides when to close. */
export default function EmojiPicker({ onPick, className = '' }: { onPick: (emoji: string) => void; className?: string }) {
  const [cat, setCat] = useState(CATEGORIES[0].id)
  const current = CATEGORIES.find(c => c.id === cat) ?? CATEGORIES[0]
  return (
    <div role="dialog" aria-label="Emoji picker" className={`w-[18.5rem] max-w-[calc(100vw-2rem)] rounded-xl border border-border-default bg-surface-elevated shadow-xl overflow-hidden ${className}`}>
      <div role="tablist" aria-label="Emoji categories" className="flex border-b border-border-default">
        {CATEGORIES.map(c => (
          <button
            key={c.id}
            type="button"
            role="tab"
            aria-selected={cat === c.id}
            aria-label={c.label}
            title={c.label}
            onClick={() => setCat(c.id)}
            className={`flex-1 h-9 text-base ${cat === c.id ? 'bg-surface-secondary border-b-2 border-primary-500' : 'hover:bg-surface-secondary'}`}
          >
            {c.icon}
          </button>
        ))}
      </div>
      <div role="tabpanel" className="grid grid-cols-8 gap-0.5 p-2 h-44 overflow-y-auto content-start">
        {current.emojis.map(e => (
          <button key={e} type="button" onClick={() => onPick(e)} aria-label={e} className="h-8 w-8 rounded-md text-xl leading-none flex items-center justify-center hover:bg-surface-secondary">
            {e}
          </button>
        ))}
      </div>
    </div>
  )
}
