import { successResponse, errorResponse } from "../../utils/helpers.js";
import * as authService from "./auth.service.js";
import { loginSchema, registerSchema } from "./auth.schema.js";

export const register = async (req, res) => {
  try {
    const payload = registerSchema.parse(req.body);
    const { user, token } = await authService.register(payload);

    return successResponse(
      res,
      {
        user: { id: user.id, name: user.name, email: user.email },
        token,
      },
      "User registered successfully",
      201,
    );
  } catch (error) {
    return errorResponse(
      res,
      error.message || "Registration failed",
      error.statusCode || 400,
      error.errors || null,
    );
  }
};

export const login = async (req, res) => {
  try {
    const payload = loginSchema.parse(req.body);
    const { user, token } = await authService.login(payload);

    return successResponse(
      res,
      { user: { id: user.id, email: user.email }, token },
      "Login successful",
    );
  } catch (error) {
    return errorResponse(
      res,
      error.message || "Login failed",
      error.statusCode || 401,
      error.errors || null,
    );
  }
};
