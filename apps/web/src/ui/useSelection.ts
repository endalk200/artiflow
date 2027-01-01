import { useRef, useState } from "react"

/** Which rows of a list are selected. Only what is listed counts, so that nothing out of sight is ever changed. */
export const useSelection = <Item extends { readonly id: string }>(listed: ReadonlyArray<Item>) => {
  const [ids, setIds] = useState<ReadonlySet<string>>(new Set())
  const anchor = useRef<string>(undefined)
  return {
    selected: listed.filter((item) => ids.has(item.id)),
    /** Selects one item, or with a range everything between it and the one that was chosen before. */
    select: (index: number, on: boolean, range: boolean) => {
      const from = range ? listed.findIndex((item) => item.id === anchor.current) : -1
      const chosen = listed.slice(
        from === -1 ? index : Math.min(from, index),
        (from === -1 ? index : Math.max(from, index)) + 1,
      )
      const next = new Set(ids)
      for (const { id } of chosen) {
        if (on) next.add(id)
        else next.delete(id)
      }
      setIds(next)
      anchor.current = listed[index]?.id
    },
    selectAll: (on: boolean) => setIds(new Set(on ? listed.map((item) => item.id) : [])),
  }
}
