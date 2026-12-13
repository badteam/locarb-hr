import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

export const PAGE_SIZE = 50

// Server mode: one page at a time from Supabase.
//   build(from, to) must return a query that uses .select(cols, { count: 'exact' }) and .range(from, to).
//   deps: filters/search; when they change we go back to page 1.
//   Pass build = null to skip loading (e.g. while a filter is not ready yet).
// Returns { rows, total, page, pages, setPage, loading, error, reload, pageSize }.
export function usePaged(build, deps = [], { pageSize = PAGE_SIZE } = {}) {
  const [page, setPage] = useState(1)
  const [res, setRes] = useState({ rows: [], total: 0, loading: true, error: null, key: null })
  const [tick, setTick] = useState(0)
  const buildRef = useRef(build)
  useEffect(() => { buildRef.current = build })
  const depKey = JSON.stringify(deps)
  const [seen, setSeen] = useState(depKey)
  // filters changed: back to page 1 (React's "adjust state on prop change" pattern)
  if (seen !== depKey) { setSeen(depKey); setPage(1) }
  const reqKey = `${depKey}|${page}|${tick}|${pageSize}`

  useEffect(() => {
    if (seen !== depKey) return
    const make = buildRef.current
    let live = true
    const from = (page - 1) * pageSize
    Promise.resolve(make ? make(from, from + pageSize - 1) : { data: [], count: 0 }).then(({ data, count, error }) => {
      if (!live) return
      if (error) { setRes((r) => ({ ...r, loading: false, error, key: reqKey })); return }
      const n = count ?? (data?.length || 0)
      // the list got shorter under us (a delete): step back to the last page
      if (!data?.length && page > 1 && n > 0) { setPage(Math.max(1, Math.ceil(n / pageSize))); return }
      setRes({ rows: data || [], total: n, loading: false, error: null, key: reqKey })
    }, (error) => { if (live) setRes((r) => ({ ...r, loading: false, error, key: reqKey })) })
    return () => { live = false }
  }, [reqKey]) // eslint-disable-line react-hooks/exhaustive-deps

  const reload = useCallback(() => setTick((t) => t + 1), [])
  const pages = Math.max(1, Math.ceil(res.total / pageSize))
  const loading = res.key !== reqKey
  return { rows: res.rows, total: res.total, page, pages, setPage, loading, error: res.error, reload, pageSize }
}

// Client mode: page an array that is already loaded (and filtered) in the browser.
//   resetKey: anything (search text, filters) that should send the view back to page 1.
export function useClientPaged(list, { pageSize = PAGE_SIZE, resetKey } = {}) {
  const [page, setPage] = useState(1)
  const arr = useMemo(() => list || [], [list])
  const total = arr.length
  const pages = Math.max(1, Math.ceil(total / pageSize))
  const key = JSON.stringify(resetKey ?? null)
  const [seen, setSeen] = useState(key)
  // filters/search changed: back to page 1 (React's "adjust state on prop change" pattern)
  if (seen !== key) { setSeen(key); setPage(1) }
  const cur = Math.min(seen !== key ? 1 : page, pages)
  const rows = useMemo(() => arr.slice((cur - 1) * pageSize, cur * pageSize), [arr, cur, pageSize])
  return { rows, total, page: cur, pages, setPage, pageSize }
}
