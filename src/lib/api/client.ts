/**
 * Sundara Billing Central Axios Client
 * Direct backend communication, auto-auth token injector, and anti-cache controls.
 */

import axios, { AxiosInstance, InternalAxiosRequestConfig } from "axios";
import Cookies from "js-cookie";

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL ||
  process.env.BACKEND_INTERNAL_URL ||
  "http://localhost:5000";

export interface ApiResponse<T = any> {
  success: boolean;
  message?: string;
  data: T;
  pagination?: {
    currentPage: number;
    totalPages: number;
    totalItems: number;
    limit: number;
    hasNextPage: boolean;
    hasPrevPage: boolean;
  };
  kpi?: Record<string, any>;
}

export interface ApiRequestOptions {
  method?: "GET" | "POST" | "PUT" | "DELETE" | "PATCH" | string;
  params?: Record<string, any>;
  body?: any;
  headers?: Record<string, string>;
  skipDeduplication?: boolean;
}

// 1. Core Axios Instance
export const axiosInstance: AxiosInstance = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
  timeout: 30000,
});

// 2. Request Interceptor: Injects Auth Bearer Token & Anti-Cache Headers
axiosInstance.interceptors.request.use(
  (config: InternalAxiosRequestConfig) => {
    // Anti-caching headers so live database updates reflect immediately
    config.headers["Cache-Control"] = "no-cache, no-store, must-revalidate";
    config.headers["Pragma"] = "no-cache";
    config.headers["Expires"] = "0";

    // Anti-cache query timestamp for all GET requests
    if (config.method?.toUpperCase() === "GET") {
      config.params = {
        ...config.params,
        _t: Date.now(),
      };
    }

    // Auto-inject JWT token from Cookie or localStorage
    let token = Cookies.get("sundara_auth_token");
    if (!token && typeof window !== "undefined") {
      token = localStorage.getItem("sundara_auth_token") || undefined;
    }

    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }

    return config;
  },
  (error) => Promise.reject(error)
);

// 3. Response Interceptor: Extracts payload and formats error messages
axiosInstance.interceptors.response.use(
  (response) => {
    return response.data;
  },
  (error) => {
    const errorData = error.response?.data;
    const errorMessage =
      errorData?.message ||
      (errorData?.errors && Array.isArray(errorData.errors)
        ? errorData.errors.map((e: any) => e.message).join(", ")
        : error.message || "Network request failed");

    const customError = new Error(errorMessage) as any;
    customError.status = error.response?.status;
    customError.data = errorData;
    return Promise.reject(customError);
  }
);

/**
 * Normalizes endpoint into a clean subpath with leading '/api/'
 */
function normalizeEndpoint(endpoint: string): string {
  let clean = endpoint.trim();
  if (clean.startsWith("/")) clean = clean.substring(1);
  if (!clean.startsWith("api/")) clean = `api/${clean}`;
  return `/${clean}`;
}

/**
 * Universal apiClient wrapper maintaining backward compatibility for all API files
 */
export async function apiClient<T = any>(
  endpoint: string,
  options: ApiRequestOptions = {}
): Promise<ApiResponse<T>> {
  const url = normalizeEndpoint(endpoint);
  const method = (options.method || "GET").toUpperCase();
  const isFormData =
    typeof FormData !== "undefined" && options.body instanceof FormData;

  const response = await axiosInstance.request({
    url,
    method,
    params: options.params,
    data: options.body,
    headers: isFormData
      ? {
          "Content-Type": "multipart/form-data",
          ...(options.headers || {}),
        }
      : {
          "Content-Type": "application/json",
          ...(options.headers || {}),
        },
  });

  return response as unknown as ApiResponse<T>;
}
