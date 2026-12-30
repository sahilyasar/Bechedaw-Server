import { Router } from "express";
import { userController } from "./user.controller.js";

export function userRoutes(users) {
  const router = Router();
  const { getProfile, updateProfile } = userController(users);
  router.route("/me").get(getProfile).patch(updateProfile);
  return router;
}
