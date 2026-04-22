// server/modules/wanted/middleware/validate.js
import { getMessage } from '../utils/messages.js';
import { z } from 'zod';

/**
 * Zod validation middleware factory for request body
 */
export const validate = (schema) => {
  return async (req, res, next) => {
    try {
      const lang = req.preferredLanguage || 'en';
      const schemaWithLang = typeof schema === 'function' ? schema(lang) : schema;

      const validated = await schemaWithLang.parseAsync(req.body);
      req.body = validated;

      next();
    } catch (error) {
      if (error.name === 'ZodError') {
        const formattedErrors = error.errors.map(err => ({
          field: err.path.join('.'),
          message: err.message,
          code: err.code,
        }));

        return res.status(400).json({
          success: false,
          message: getMessage('error', 'validation_error', req.preferredLanguage),
          errors: formattedErrors,
        });
      }

      next(error);
    }
  };
};

/**
 * Validate query parameters
 */
export const validateQuery = (schema) => {
  return async (req, res, next) => {
    try {
      const lang = req.preferredLanguage || 'en';
      const schemaWithLang = typeof schema === 'function' ? schema(lang) : schema;

      const validated = await schemaWithLang.parseAsync(req.query);
      req.query = validated;

      next();
    } catch (error) {
      if (error.name === 'ZodError') {
        const formattedErrors = error.errors.map(err => ({
          field: err.path.join('.'),
          message: err.message,
          code: err.code,
        }));

        return res.status(400).json({
          success: false,
          message: getMessage('error', 'validation_error', req.preferredLanguage),
          errors: formattedErrors,
        });
      }

      next(error);
    }
  };
};

/**
 * Validate route parameters
 */
export const validateParams = (schema) => {
  return async (req, res, next) => {
    try {
      const lang = req.preferredLanguage || 'en';
      const schemaWithLang = typeof schema === 'function' ? schema(lang) : schema;

      const validated = await schemaWithLang.parseAsync(req.params);
      req.params = validated;

      next();
    } catch (error) {
      if (error.name === 'ZodError') {
        const formattedErrors = error.errors.map(err => ({
          field: err.path.join('.'),
          message: err.message,
          code: err.code,
        }));

        return res.status(400).json({
          success: false,
          message: getMessage('error', 'validation_error', req.preferredLanguage),
          errors: formattedErrors,
        });
      }

      next(error);
    }
  };
};

/**
 * Sanitize input (prevent XSS)
 */
export const sanitize = (fields = []) => {
  return (req, res, next) => {
    try {
      const sanitizeHtml = (text) => {
        if (typeof text !== 'string') return text;
        return text
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&#x27;')
          .replace(/\//g, '&#x2F;');
      };

      if (fields.length === 0) {
        // Sanitize all string fields in body
        Object.keys(req.body).forEach(key => {
          if (typeof req.body[key] === 'string') {
            req.body[key] = sanitizeHtml(req.body[key]);
          }
        });
      } else {
        // Sanitize only specified fields
        fields.forEach(field => {
          if (req.body[field] && typeof req.body[field] === 'string') {
            req.body[field] = sanitizeHtml(req.body[field]);
          }
        });
      }

      next();
    } catch (error) {
      next(error);
    }
  };
};
