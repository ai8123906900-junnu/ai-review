import { Hono } from "hono";
import authApi from "./auth-route";
import cardApi from "./card-route";
import feedbackApi from "./feedback-route";
import adminApi from "./admin-route";

const allRoutes = new Hono();


allRoutes.route("/auth", authApi);
allRoutes.route("/card", cardApi);
allRoutes.route("/feedback", feedbackApi);
allRoutes.route("/admin", adminApi);

export default allRoutes