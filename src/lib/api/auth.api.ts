/**
 * Authentication API Service
 * Direct backend communication using Axios
 */

import { axiosInstance } from "./client";
import Cookies from "js-cookie";

export interface LoginCredentials {
  email: string;
  password: string;
}

export interface UserSession {
  id: number;
  name: string;
  email: string;
  role: "ADMIN" | "EMPLOYEE" | string;
  roleTitle?: string;
  roleId?: string;
  status: string;
  permissions?: Record<
    string,
    {
      canView: boolean;
      canCreate: boolean;
      canEdit: boolean;
      canDelete: boolean;
    }
  >;
}

export interface AuthLoginResponse {
  user: UserSession;
}

/**
 * Direct Login via Express Backend API
 */
export async function loginUser(
  credentials: LoginCredentials
): Promise<AuthLoginResponse> {
  const response: any = await axiosInstance.post(
    "/api/auth/login",
    credentials
  );

  const token = response?.data?.token;
  const user = response?.data?.user;

  if (!token || !user) {
    throw new Error(response?.message || "Invalid email or password");
  }

  // Save token & user in Cookie & LocalStorage
  Cookies.set("sundara_auth_token", token, { expires: 7 });
  Cookies.set("sundara_user", JSON.stringify(user), { expires: 7 });
  if (typeof window !== "undefined") {
    localStorage.setItem("sundara_auth_token", token);
    localStorage.setItem("sundara_user", JSON.stringify(user));
  }

  return { user };
}

/**
 * Logout and clear all auth tokens & cookies
 */
export async function logoutUser(): Promise<void> {
  Cookies.remove("sundara_auth_token");
  Cookies.remove("sundara_user");
  if (typeof window !== "undefined") {
    localStorage.removeItem("sundara_auth_token");
    localStorage.removeItem("sundara_user");
  }
}

/**
 * Retrieves currently active session and verifies with backend
 */
export async function getCurrentSession(): Promise<UserSession | null> {
  try {
    let token = Cookies.get("sundara_auth_token");
    let cachedUserStr = Cookies.get("sundara_user");

    if (typeof window !== "undefined") {
      if (!token) token = localStorage.getItem("sundara_auth_token") || undefined;
      if (!cachedUserStr) cachedUserStr = localStorage.getItem("sundara_user") || undefined;
    }

    if (!token) return null;

    // Verify token with backend /api/auth/me
    const response: any = await axiosInstance.get("/api/auth/me");
    if (response?.data) {
      const user = response.data;
      Cookies.set("sundara_user", JSON.stringify(user), { expires: 7 });
      if (typeof window !== "undefined") {
        localStorage.setItem("sundara_user", JSON.stringify(user));
      }
      return user;
    }

    if (cachedUserStr) {
      return JSON.parse(cachedUserStr);
    }

    return null;
  } catch {
    // If token invalid / expired, clean up
    logoutUser().catch(() => {});
    return null;
  }
}
