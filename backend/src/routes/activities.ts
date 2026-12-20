import { Router } from "express";
import { activityInputSchema } from "../domain/activity";
import { dateQuerySchema } from "../domain/time";
import { unauthorized } from "../http/errors";
import { parseInput } from "../lib/validation";
import { requireSession } from "../middleware/require-session";
import { createActivity, listActivities } from "../services/activities";

export const activitiesRouter = Router();

activitiesRouter.use(requireSession);

activitiesRouter.post("/", async (request, response) => {
  const auth = request.auth;
  if (!auth) {
    throw unauthorized();
  }

  const input = parseInput(activityInputSchema, request.body);
  const activity = await createActivity(auth.userId, input);
  response.status(201).json(activity);
});

activitiesRouter.get("/", async (request, response) => {
  const auth = request.auth;
  if (!auth) {
    throw unauthorized();
  }

  const { date } = parseInput(dateQuerySchema, request.query);
  const activities = await listActivities(
    auth.userId,
    date,
    auth.user.timeZone,
  );
  response.json(activities);
});
