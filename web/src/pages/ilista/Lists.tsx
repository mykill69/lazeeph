// My Lists: every shopping list and checklist, with progress. Search by list or item name; archived ones apart.
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ListSkeleton } from '../../components/Skeleton'
import { Banner } from '../../components/ui'
import { IconCart, IconCheck } from '../../components/icons'
import { ArtShopping } from '../../components/illustrations'
import { Bar, Card, IconTile, Row, Rows, SearchField } from '../../components/screen'
import { money, whenLabel, type List } from '../../lib/ilista'
import { Empty, Filters, il, useIl } from './ILista'

const VIEW = [['shopping', 'Shopping'], ['checklist', 'Checklists'], ['archived', 'Archived']] as const

export default function Lists() {
  const nav = useNavigate()
  const { add, stamp } = useIl()
  const [view, setView] = useState<typeof VIEW[number][0]>('shopping')
  const [q, setQ] = useState('')
  const [rows, setRows] = useState<List[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    const params = new URLSearchParams(view === 'archived' ? { archived: '1' } : { kind: view })
    if (q.trim()) params.set('q', q.trim())
    const t = setTimeout(() => il<{ lists: List[] }>(`/lists?${params}`).then((r) => alive && (setRows(r.lists), setErr(null))).catch((e) => alive && setErr(e.message)), q ? 300 : 0)
    return () => { alive = false; clearTimeout(t) }
  }, [view, q, stamp])

  return (
    <>
      <div className="px-4 pt-4">
        <SearchField id="ll-q" value={q} onChange={setQ} placeholder="Search lists and items" />
        <div className="mt-3"><Filters label="Lists" value={view} onChange={setView} options={VIEW} /></div>
      </div>
      {err && <div className="mx-4 mt-3"><Banner tone="error">{err}</Banner></div>}
      <Card className="mt-3">
        {!rows ? <div className="p-4"><ListSkeleton rows={3} /></div>
          : !rows.length ? <Empty art={!q && view !== 'archived' ? <ArtShopping size={88} /> : undefined} title={!q && view !== 'archived' ? 'No lists yet' : undefined}
            text={q ? 'No list has that.' : view === 'archived' ? 'No archived lists.' : 'Make one for groceries, school or errands. Send it to Pabakal when it is time to buy.'}
            cta={!q && view !== 'archived' ? 'New list' : undefined} onClick={() => add('list', { kind: view })} />
          : (
            <Rows>
              {rows.map((l) => (
                <Row key={l.id} onClick={() => nav(`/ride/ilista/lists/${l.id}`)}
                  icon={<IconTile tone={l.buy_at && !l.used_at ? 'brand' : 'neutral'}>{l.kind === 'shopping' ? <IconCart size={20} /> : <IconCheck size={20} />}</IconTile>}
                  title={<span className="font-semibold">{l.name}</span>}
                  sub={[
                    l.total ? `${l.done} of ${l.total} ${l.kind === 'shopping' ? 'bought' : 'done'}` : 'Empty',
                    l.estimate ? `~${money(l.estimate)} to go` : null,
                    l.buy_at && !l.used_at ? `Buy ${whenLabel(l.buy_at.slice(0, 10), l.buy_at.slice(11, 16)).toLowerCase()}` : null,
                    l.used_at ? 'Sent to Pabakal' : null,
                  ].filter(Boolean).join(' · ')}>
                  <Bar value={l.total ? l.done / l.total : 0} className="w-12 shrink-0" />
                </Row>
              ))}
            </Rows>
          )}
      </Card>
    </>
  )
}
