export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public errors?: Record<string, string>
  ) {
    super(message)
  }

  static badRequest(message: string, errors?: Record<string, string>) {
    return new ApiError(400, message, errors)
  }
  static unauthorized(message = "Please log in to continue.") {
    return new ApiError(401, message)
  }
  static forbidden(message = "You do not have permission to do this.") {
    return new ApiError(403, message)
  }
  static notFound(message = "Not found.") {
    return new ApiError(404, message)
  }
  static conflict(message: string) {
    return new ApiError(409, message)
  }
}
