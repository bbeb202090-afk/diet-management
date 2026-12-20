export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fields?: Record<string, string>;

  constructor(
    status: number,
    code: string,
    message: string,
    fields?: Record<string, string>,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

export function validationError(fields: Record<string, string>): ApiError {
  return new ApiError(422, "VALIDATION_ERROR", "输入不合法", fields);
}

export function unauthorized(): ApiError {
  return new ApiError(401, "UNAUTHORIZED", "请先建立会话");
}
