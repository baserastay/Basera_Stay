// An error that carries an HTTP status and a safe message for the client.
export class ApiError extends Error {
  constructor(status, message, details) {
    super(message)
    this.status = status
    this.details = details
  }
  static badRequest(msg = 'Bad request', details) { return new ApiError(400, msg, details) }
  static unauthorized(msg = 'Please log in') { return new ApiError(401, msg) }
  static forbidden(msg = 'You do not have permission to do this') { return new ApiError(403, msg) }
  static notFound(msg = 'Not found') { return new ApiError(404, msg) }
  static conflict(msg = 'Already exists') { return new ApiError(409, msg) }
}
