import type {
  ErrorRequestHandler,
  RequestHandler,
  Response,
} from "express";
import { ApiError } from "./errors";

type ErrorBody = {
  error: {
    code: string;
    message: string;
    requestId: string;
    fields?: Record<string, string>;
    retryable?: boolean;
  };
};

function send(
  response: Response,
  status: number,
  code: string,
  message: string,
  requestId: string,
  fields?: Record<string, string>,
  retryable?: boolean,
): void {
  const body: ErrorBody = {
    error: {
      code,
      message,
      requestId,
      ...(fields ? { fields } : {}),
      ...(retryable !== undefined ? { retryable } : {}),
    },
  };
  response.status(status).json(body);
}

export const notFound: RequestHandler = (request, response) => {
  send(response, 404, "NOT_FOUND", "接口不存在", request.id);
};

export const errorHandler: ErrorRequestHandler = (
  error,
  request,
  response,
  next,
) => {
  if (response.headersSent) {
    next(error);
    return;
  }

  if (error instanceof ApiError) {
    send(
      response,
      error.status,
      error.code,
      error.message,
      request.id,
      error.fields,
      error.retryable,
    );
    return;
  }

  if (isPayloadTooLarge(error)) {
    send(response, 413, "PAYLOAD_TOO_LARGE", "请求体过大", request.id);
    return;
  }

  if (error instanceof SyntaxError && "body" in error) {
    send(response, 400, "INVALID_JSON", "JSON 格式不合法", request.id);
    return;
  }

  console.error("[api] unhandled error", {
    requestId: request.id,
    method: request.method,
    path: request.path,
    error,
  });
  send(response, 500, "INTERNAL_ERROR", "服务器内部错误", request.id);
};

function isPayloadTooLarge(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "type" in error &&
    (error as { type?: unknown }).type === "entity.too.large"
  );
}
