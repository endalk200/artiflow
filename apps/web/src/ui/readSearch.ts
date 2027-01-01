import { Schema } from "effect"

/** Reads every value in the address as text, so that the code "23E45678" or the tag "2027" is not taken for a number. */
export const parseSearch = (search: string): Record<string, string> => Object.fromEntries(new URLSearchParams(search))

/** Keeps every filter that is valid on its own, so one bad value in the address does not lose the others. */
export const readSearch = <Fields extends Schema.Struct.Fields>(
  filter: Schema.Struct<Fields> & Schema.Decoder<unknown>,
) => {
  const decode = Schema.decodeUnknownOption(filter)
  return (search: Record<string, unknown>): Schema.Struct<Fields>["Type"] =>
    Object.assign(
      {},
      ...Object.keys(filter.fields).flatMap((name) => {
        const value = search[name]
        if (value === undefined || value === "") return []
        const decoded = decode({ [name]: value })
        return decoded._tag === "Some" ? [decoded.value] : []
      }),
    )
}
