const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" })
export const formatDate = (millis: number) => dateFormat.format(millis)

export const formatSize = (bytes: number) => {
  if (bytes < 1000) return `${bytes} B`
  const [value, unit] = bytes < 1_000_000 ? [bytes / 1000, "kB"] : [bytes / 1_000_000, "MB"]
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${unit}`
}

export const formatCount = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`
