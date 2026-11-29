/**
 * The one place the interface talks to the API. Every call goes to the
 * page's own origin, names the role of the person at the screen, and
 * checks a successful answer against its schema, and turns an error
 * answer into an `ApiFailure` the screens can show.
 */
import type { z } from 'zod'

/** The two roles a person at the screen can have. */
export type Role = 'finance_lead' | 'tax_advisor'

/** The kinds of error the API answers with (see its documentation). */
export type ErrorCode =
  | 'validation_error'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'unavailable'
  | 'internal_error'
  | 'unreachable'
  | 'not_understood'

/** One field of a request that the API found wrong. */
export interface FailureDetail {
  path: string
  message: string
}

/**
 * An answer of the API that is not a success, or no answer at all
 * (`unreachable`). The message is written to be shown as it is.
 */
export class ApiFailure extends Error {
  readonly code: ErrorCode
  readonly details: FailureDetail[]

  constructor(code: ErrorCode, message: string, details: FailureDetail[] = []) {
    super(message)
    this.name = 'ApiFailure'
    this.code = code
    this.details = details
  }
}

/** The sentence to show for a failed call, whatever was thrown. */
export function failureMessage(error: unknown): string {
  return error instanceof ApiFailure
    ? error.message
    : 'Something went wrong. Nothing was changed; please try again.'
}

/** The fields the API found wrong; none for any other failure. */
export function failureDetails(error: unknown): FailureDetail[] {
  return error instanceof ApiFailure ? error.details : []
}

const UNREACHABLE =
  'The system cannot be reached. Nothing was changed; please try again.'

interface ErrorAnswer {
  error?: { code?: ErrorCode; message?: string; details?: FailureDetail[] }
}

const NOT_UNDERSTOOD =
  'The system answered in a way this page does not understand. Nothing was changed; reload the page.'

interface Call<S extends z.ZodType> {
  /** What a successful answer must look like. */
  schema: S
  /** When given, the call is a POST with this as its JSON body. */
  body?: unknown
}

/**
 * Calls the API and returns what it answered, checked against the schema.
 *
 * @throws ApiFailure with the API's own code and message; `unreachable`
 *   when no answer came; `not_understood` when a successful answer does not
 *   have the shape the page relies on (the two were built apart).
 */
export async function callApi<S extends z.ZodType>(
  path: string,
  role: Role,
  { schema, body }: Call<S>,
): Promise<z.output<S>> {
  let response: Response
  try {
    response = await fetch(`/api${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        'x-role': role,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  } catch {
    throw new ApiFailure('unreachable', UNREACHABLE)
  }
  let answer: unknown
  try {
    answer = await response.json()
  } catch {
    throw new ApiFailure('unreachable', UNREACHABLE)
  }
  if (response.ok) {
    const checked = schema.safeParse(answer)
    if (!checked.success) {
      throw new ApiFailure('not_understood', NOT_UNDERSTOOD)
    }
    return checked.data
  }
  const { error } = answer as ErrorAnswer
  throw new ApiFailure(
    error?.code ?? 'internal_error',
    error?.message ?? UNREACHABLE,
    error?.details ?? [],
  )
}
