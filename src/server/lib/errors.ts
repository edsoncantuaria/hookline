export class AppError extends Error {
  statusCode: number;
  code: string;
  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function badRequest(message: string, code = "bad_request"): AppError {
  return new AppError(400, code, message);
}

export function unauthorized(message = "Authentication required."): AppError {
  return new AppError(401, "unauthorized", message);
}

export function forbidden(message = "Access denied."): AppError {
  return new AppError(403, "forbidden", message);
}

export function notFound(message = "Not found."): AppError {
  return new AppError(404, "not_found", message);
}

export function conflict(message: string, code = "conflict"): AppError {
  return new AppError(409, code, message);
}
