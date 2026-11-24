export type MembershipErrorCode =
  | "VALIDATION_ERROR"
  | "NOT_FOUND"
  | "CONFLICT"
  | "FORBIDDEN"
  | "INVALID_STATE_TRANSITION";

export class MembershipError extends Error {
  public readonly code: MembershipErrorCode;
  public readonly statusCode: 400 | 403 | 404 | 409 | 422;

  constructor(
    code: MembershipErrorCode,
    message: string,
    statusCode: 400 | 403 | 404 | 409 | 422
  ) {
    super(message);
    this.name = "MembershipError";
    this.code = code;
    this.statusCode = statusCode;
  }
}
