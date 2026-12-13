import { useLang } from '../lib/i18n.jsx'

// One shared bar under a long list: السابق / صفحة X من Y (N) / التالي
// Shows nothing when everything fits on one page.
export default function Pager({ page, pages, total, setPage, loading = false, style }) {
  const { tr } = useLang()
  if (!pages || pages <= 1) return null
  const go = (p) => { setPage(p); if (typeof window !== 'undefined') window.scrollTo?.({ top: 0, behavior: 'smooth' }) }
  return (
    <div className="row" style={{ justifyContent: 'center', flexWrap: 'wrap', gap: 10, padding: 12, ...style }}>
      <button type="button" className="btn" disabled={loading || page <= 1} onClick={() => go(page - 1)}>{tr('السابق')}</button>
      <span className="sub" style={{ minWidth: 120, textAlign: 'center' }}>
        {tr('صفحة {p} من {n}', { p: page, n: pages })}{total != null ? ` (${total})` : ''}
      </span>
      <button type="button" className="btn" disabled={loading || page >= pages} onClick={() => go(page + 1)}>{tr('التالي')}</button>
    </div>
  )
}
