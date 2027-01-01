const DAY_MILLIS = 24 * 60 * 60 * 1000

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" })
export const formatDate = (millis: number) => dateFormat.format(millis)

const dateTimeFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "full", timeStyle: "short" })
export const formatDateTime = (millis: number) => dateTimeFormat.format(millis)

const ageFormat = new Intl.RelativeTimeFormat(undefined, { numeric: "auto", style: "short" })
/** How long ago something happened, or its date when that was more than a week ago. */
export const formatAge = (millis: number, now: number) => {
  const minutes = Math.floor((now - millis) / 60_000)
  if (minutes < 1) return ageFormat.format(0, "second")
  if (minutes < 60) return ageFormat.format(-minutes, "minute")
  if (minutes < 24 * 60) return ageFormat.format(-Math.floor(minutes / 60), "hour")
  if (minutes < 7 * 24 * 60) return ageFormat.format(-Math.floor(minutes / (24 * 60)), "day")
  return formatDate(millis)
}

export const daysUntil = (millis: number, now: number) => Math.max(0, Math.ceil((millis - now) / DAY_MILLIS))

export const formatSize = (bytes: number) => {
  if (bytes < 1000) return `${bytes} B`
  const [value, unit] =
    bytes < 1_000_000
      ? [bytes / 1000, "kB"]
      : bytes < 1_000_000_000
        ? [bytes / 1_000_000, "MB"]
        : [bytes / 1_000_000_000, "GB"]
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${unit}`
}

export const formatCount = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`
