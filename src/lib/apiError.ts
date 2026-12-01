export class ApiRequestError extends Error {
  status: number;
  code?: string;
  quota?: unknown;

  constructor(message: string, status: number, code?: string, quota?: unknown) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.code = code;
    this.quota = quota;
  }
}
