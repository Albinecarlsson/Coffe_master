export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export async function apiGet<T>(path: string): Promise<T> {
  const response = await fetch(path);
  if (!response.ok) {
    const text = await response.text();
    throw new ApiError(text || `${response.status} ${response.statusText}`, response.status);
  }
  return (await response.json()) as T;
}

export async function apiPost<T = unknown>(path: string, body?: unknown): Promise<T> {
  const init: RequestInit = { method: "POST" };
  if (body !== undefined) {
    init.headers = { "Content-Type": "application/json" };
    init.body = JSON.stringify(body);
  }
  const response = await fetch(path, init);
  const text = await response.text();
  let parsed: { detail?: string } | null = null;
  try {
    parsed = text ? (JSON.parse(text) as { detail?: string }) : null;
  } catch {
    parsed = { detail: text };
  }
  if (!response.ok) {
    throw new ApiError(
      (parsed && parsed.detail) || `${response.status} ${response.statusText}`,
      response.status,
    );
  }
  return parsed as T;
}
