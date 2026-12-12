export type ServiceErrorCode =
  | "PACKAGE_NOT_FOUND"
  | "RULE_PROFILE_NOT_FOUND"
  | "ACTIVE_ATTEMPT"
  | "NOT_FOUND"
  | "ITEM_REVISION_CONFLICT"
  | "ATTEMPT_REVISION_CONFLICT"
  | "ATTEMPT_COMPLETED"
  | "INVALID_SELECTION"
  | "IDEMPOTENCY_KEY_REUSED"
  | "INVALID_GUEST_TOKEN"
  | "FORBIDDEN"
  | "INVALID_PACKAGE_BUNDLE"
  | "PACKAGE_EXPORT_FAILED";

export class ServiceError extends Error {
  readonly status: number;
  readonly code: ServiceErrorCode;
  readonly details?: Record<string, unknown>;

  constructor(
    status: number,
    code: ServiceErrorCode,
    message: string,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = "ServiceError";
    this.status = status;
    this.code = code;
    this.details = details;
    Object.setPrototypeOf(this, new.target.prototype);
  }

  toJSON(): {
    error: {
      code: ServiceErrorCode;
      message: string;
      details?: Record<string, unknown>;
    };
  } {
    return {
      error: {
        code: this.code,
        message: this.message,
        ...(this.details !== undefined ? { details: this.details } : {}),
      },
    };
  }
}
