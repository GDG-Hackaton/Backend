const normalizeMeta = (meta = {}) =>
  Object.entries(meta).reduce((result, [key, value]) => {
    if (value instanceof Error) {
      result[key] = {
        message: value.message,
        stack: value.stack,
      };
      return result;
    }

    result[key] = value;
    return result;
  }, {});

export const logBootstrap = (level, message, meta = {}) => {
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    message,
    ...normalizeMeta(meta),
  };

  const stream = level === 'error' ? process.stderr : process.stdout;
  stream.write(`${JSON.stringify(entry)}\n`);
};

export default logBootstrap;
