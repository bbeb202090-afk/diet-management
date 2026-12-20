import type { SessionUser } from "../services/session";

declare global {
  namespace Express {
    interface Request {
      id: string;
      auth?: {
        sessionId: string;
        userId: string;
        user: SessionUser;
        expiresAt: Date;
      };
    }
  }
}

export {};
