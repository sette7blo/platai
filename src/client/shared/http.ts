// JSON requests to the Platai API. Every feature's api.ts goes through here.

export class ApiError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }

  // The field a validation message names ("servings must be ..."), if any.
  field(fields: string[]): string | null {
    return fields.find((field) => new RegExp(`^${field}\\b`).test(this.message)) ?? null
  }
}

export interface RequestOptions {
  method?: string
  body?: unknown
  raw?: BodyInit
  headers?: Record<string, string>
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { ...options.headers }
  let body: BodyInit | undefined = options.raw
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify(options.body)
  }
  let response: Response
  try {
    response = await fetch(path, { method: options.method ?? 'GET', headers, body })
  } catch {
    throw new ApiError('Platai could not be reached. Check the connection and try again.', 0)
  }
  if (response.status === 204) return undefined as T
  const data = await response.json().catch(() => null) as { error?: string } | null
  if (!response.ok) throw new ApiError(data?.error || `Request failed (${response.status})`, response.status)
  return data as T
}
