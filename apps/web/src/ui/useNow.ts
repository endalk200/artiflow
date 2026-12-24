import { useEffect, useState } from "react"

/** The current time, which moves on every minute so that relative dates stay true while a page is open. */
export const useNow = () => {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(timer)
  }, [])
  return now
}
