import { env } from "../config/env.js";

const trimTrailingSlash = (value = "") => String(value).replace(/\/+$/, "");

export const buildPublicAssetUrl = (assetPath = "", req = null) => {
  if (typeof assetPath !== "string" || !assetPath.trim()) {
    return assetPath;
  }

  if (/^https?:\/\//i.test(assetPath)) {
    return assetPath;
  }

  const normalizedPath = assetPath.startsWith("/")
    ? assetPath
    : `/${assetPath}`;

  const requestOrigin = req
    ? `${req.protocol}://${req.get("host")}`
    : "";
  const baseUrl = trimTrailingSlash(requestOrigin || env.API_URL || "");

  return baseUrl ? `${baseUrl}${normalizedPath}` : normalizedPath;
};

export default buildPublicAssetUrl;
