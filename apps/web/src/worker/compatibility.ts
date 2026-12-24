import { COMPATIBILITY_HEADER, COMPATIBILITY_NUMBER } from "@artiflow/contract"

const OWN_NUMBER = String(COMPATIBILITY_NUMBER)

const fits = (headers: Headers): boolean => {
  const number = headers.get(COMPATIBILITY_HEADER)
  // Only a CLI sends a token, and one that sends no number is older than the number itself. The interface sends neither,
  // and always fits, because this server delivered it.
  return number === null ? !headers.has("authorization") : number === OWN_NUMBER
}

/**
 * Refuses a request from a CLI that does not fit this server, before anything else looks at it. The refusal is plain
 * HTTP, so that a CLI of any version can read it.
 */
export const requireCompatibility = async (
  request: Request,
  handle: (request: Request) => Promise<Response>,
): Promise<Response> => {
  const answer = fits(request.headers)
    ? await handle(request)
    : new Response(`This CLI does not fit this Artiflow, which has the compatibility number ${OWN_NUMBER}`, {
        status: 409,
      })
  // Copied, because the headers of a finished response can be read-only.
  const response = new Response(answer.body, answer)
  response.headers.set(COMPATIBILITY_HEADER, OWN_NUMBER)
  return response
}
