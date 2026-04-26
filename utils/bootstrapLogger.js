const normalizeMeta = (meta) => {
  if (!meta || typeof meta !== "object") {
    return "";
  }

  try {
    return ` ${JSON.stringify(meta)}`;
  } catch {
    return "";
  }
};

export const logBootstrap = (level, message, meta = {}) => {
  const method = typeof console[level] === "function" ? level : "log";
  console[method](`[bootstrap] ${message}${normalizeMeta(meta)}`);
};

export default logBootstrap;
