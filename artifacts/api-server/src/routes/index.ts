import { Router, type IRouter, type Request, type Response, type NextFunction } from "express";
import { getAuth } from "@clerk/express";
import healthRouter from "./health";
import trackerRouter from "./tracker";
import accountRouter from "./accounts";
import calendarRouter, { calendarFeedRouter } from "./calendars";
import { TrackerError } from "../lib/tracker-records";
import { GoogleFailure } from "../lib/google-calendar";
import { privateRequestAllowed } from "../lib/request-policy";
import { publicOrigin } from "../lib/public-origin";

const router: IRouter = Router();

router.use(healthRouter);
router.use(calendarFeedRouter);
router.use("/steady", (req, res, next) => {
  res.set({ "Cache-Control": "no-store, private", "Referrer-Policy": "no-referrer" });
  if (!getAuth(req).userId) { res.status(401).json({ error: "Sign in to access your private records." }); return; }
  // Protect reads as well as writes. Cookie policy alone must never make
  // credentialed cross-origin requests safe; CORS cannot expose private records.
  if (!privateRequestAllowed({ origin: req.get("origin"), expectedOrigin: publicOrigin(req),
    site: req.get("sec-fetch-site"), method: req.method, path: req.path })) {
    res.status(403).json({ error: "Private records must be accessed from this application." }); return;
  }
  if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) {
    if (["POST", "PUT", "PATCH"].includes(req.method) && req.body !== undefined && !req.is("application/json")) {
      res.status(415).json({ error: "Send JSON for changes to your records." }); return;
    }
  }
  next();
});
router.use(accountRouter);
router.use(calendarRouter);
router.use(trackerRouter);
router.use((error: unknown, req: Request, res: Response, _next: NextFunction) => {
  if (error instanceof TrackerError) { res.status(error.status).json({ error: error.message }); return; }
  if (error instanceof GoogleFailure) { res.status(error.authorization ? 409 : 502).json({ error: error.message }); return; }
  if (error instanceof Error && error.name === "ZodError") { res.status(400).json({ error: "Check the form fields and try again." }); return; }
  req.log.error("Private account request failed");
  res.status(500).json({ error: "Your request could not be completed. Please try again." });
});

export default router;
