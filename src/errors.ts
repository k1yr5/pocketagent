export class PocketAgentError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(message: string, statusCode = 400, code = 'bad_request') {
    super(message);
    this.name = 'PocketAgentError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export class SessionNotFoundError extends PocketAgentError {
  constructor(id: string) {
    super(`Session "${id}" was not found.`, 404, 'session_not_found');
    this.name = 'SessionNotFoundError';
  }
}

export class HttpError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly headers: Record<string, string>;

  constructor(statusCode: number, code: string, message: string, headers: Record<string, string> = {}) {
    super(message);
    this.name = 'HttpError';
    this.statusCode = statusCode;
    this.code = code;
    this.headers = headers;
  }
}
