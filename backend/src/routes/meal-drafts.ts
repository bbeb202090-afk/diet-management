import { Router, type NextFunction, type Request, type Response } from "express";
import multer from "multer";
import type { AppDependencies } from "../agents/index";
import { draftParamsSchema } from "../domain/draft";
import { ApiError, unauthorized } from "../http/errors";
import { parseInput } from "../lib/validation";
import { requireSession } from "../middleware/require-session";
import {
  confirmDraft,
  createDraft,
  discardDraft,
  getDraft,
  getDraftImage,
} from "../services/drafts";

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
    files: 1,
    fields: 4,
  },
});

function handleImageUpload(
  request: Request,
  response: Response,
  next: NextFunction,
): void {
  upload.single("image")(request, response, (error: unknown) => {
    if (!error) {
      next();
      return;
    }
    if (error instanceof multer.MulterError) {
      if (error.code === "LIMIT_FILE_SIZE") {
        next(new ApiError(413, "IMAGE_TOO_LARGE", "图片不能超过 10MB"));
        return;
      }
      next(
        validationErrorForImage(
          error.code === "LIMIT_UNEXPECTED_FILE"
            ? "一次只能上传一张图片，字段名必须是 image"
            : "上传内容不合法",
        ),
      );
      return;
    }
    next(error);
  });
}

function validationErrorForImage(message: string): ApiError {
  return new ApiError(422, "VALIDATION_ERROR", "上传内容不合法", {
    image: message,
  });
}

export function createMealDraftsRouter(deps: AppDependencies): Router {
  const router = Router();
  router.use(requireSession);

  router.post("/", handleImageUpload, async (request, response) => {
    const auth = request.auth;
    if (!auth) {
      throw unauthorized();
    }
    const testSignal = request.header("x-test-vision") ?? undefined;
    const draft = await createDraft(auth.userId, request.file, testSignal, deps);
    response.status(201).json(draft);
  });

  router.get("/:id/image", async (request, response) => {
    const auth = request.auth;
    if (!auth) {
      throw unauthorized();
    }
    const { id } = parseInput(draftParamsSchema, request.params);
    const image = await getDraftImage(auth.userId, id, deps);
    response.setHeader("Content-Type", image.contentType);
    response.setHeader("Cache-Control", "private, no-store");
    response.send(image.data);
  });

  router.get("/:id", async (request, response) => {
    const auth = request.auth;
    if (!auth) {
      throw unauthorized();
    }
    const { id } = parseInput(draftParamsSchema, request.params);
    const draft = await getDraft(auth.userId, id);
    response.json(draft);
  });

  router.post("/:id/confirm", async (request, response) => {
    const auth = request.auth;
    if (!auth) {
      throw unauthorized();
    }
    const { id } = parseInput(draftParamsSchema, request.params);
    const testSignal = request.header("x-test-text") ?? undefined;
    const result = await confirmDraft(
      auth.userId,
      id,
      request.body,
      deps,
      testSignal,
    );
    response.status(result.alreadyConfirmed ? 200 : 201).json(result.meal);
  });

  router.delete("/:id", async (request, response) => {
    const auth = request.auth;
    if (!auth) {
      throw unauthorized();
    }
    const { id } = parseInput(draftParamsSchema, request.params);
    await discardDraft(auth.userId, id, deps);
    response.status(204).end();
  });

  return router;
}
