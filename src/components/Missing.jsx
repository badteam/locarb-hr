import { useLang } from '../lib/i18n.jsx'

// Shown next to a button that stays disabled until something is filled in, so nobody taps a dead button
// without knowing why. items: [[isMissing, 'what to do'], ...]
export default function Missing({ items, ar }) {
  const { tr } = useLang()
  const t = ar ? (x) => x : tr
  const left = items.filter(([miss]) => miss).map(([, text]) => t(text))
  if (!left.length) return null
  return <span className="sub" role="status" style={{ color: 'var(--amber)', fontWeight: 600 }}>⚠️ {left.join(' · ')}</span>
}
