import { HttpError } from './httpError.js';

export function notFoundHandler(req, res, next) {
  next(new HttpError(404, `Route not found: ${req.method} ${req.originalUrl}`));
}

export function errorHandler(error, req, res, next) {
  if (res.headersSent) {
    next(error);
    return;
  }

  const status = error.status || 500;
  res.status(status).json({
    error: {
      message: status === 500 ? 'Internal server error' : error.message,
      details: error.details || undefined
    }
  });
}
