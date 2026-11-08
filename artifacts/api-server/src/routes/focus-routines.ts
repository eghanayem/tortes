import {
  CreateRoutineBody, DeleteRoutineParams, StartBreakBody, StopBreakBody,
  UpdateRoutineBody, UpdateRoutineParams,
} from "@workspace/api-zod";
import type { MutationRegistrar } from "./jobs";
import {
  createFocusRoutine, deleteFocusRoutine, startBreak, stopBreak, updateFocusRoutine,
} from "../lib/focus-routines";

export function installFocusRoutes(mutate: MutationRegistrar): void {
  mutate("post", "/steady/routines", CreateRoutineBody, (records, input) => {
    createFocusRoutine(records, input);
  });

  mutate("patch", "/steady/routines/:id", UpdateRoutineBody, (records, input, req) => {
    const { id } = UpdateRoutineParams.parse(req.params);
    updateFocusRoutine(records, id, input);
  });

  mutate("delete", "/steady/routines/:id", { parse: () => ({}) }, (records, _input, req) => {
    const { id } = DeleteRoutineParams.parse(req.params);
    deleteFocusRoutine(records, id);
  });

  mutate("post", "/steady/break/start", StartBreakBody, (records, input) => {
    startBreak(records, input);
  });

  mutate("post", "/steady/break/stop", StopBreakBody, (records, input) => {
    stopBreak(records, input.expectedActiveBreakId);
  });
}
