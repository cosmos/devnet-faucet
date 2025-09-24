/**
 * Centralized logger with comprehensive error tracking
 */

import winston from 'winston';
import path from 'path';
import fs from 'fs';
import config from '../../config/app.config.js';

// Ensure log directory exists
const logDir = config.logging.directory;
if (!fs.existsSync(logDir)) {
  fs.mkdirSync(logDir, { recursive: true });
}

// Custom format for better readability
const customFormat = winston.format.printf(({ level, message, timestamp, ...metadata }) => {
  let msg = `${timestamp} [${level.toUpperCase()}]: ${message}`;

  // Add metadata if present
  if (Object.keys(metadata).length > 0) {
    // Handle error objects specially
    if (metadata.error) {
      const err = metadata.error;
      msg += `\n  Error: ${err.message || err}`;
      if (err.stack) {
        msg += `\n  Stack: ${err.stack}`;
      }
      if (err.code) {
        msg += `\n  Code: ${err.code}`;
      }
      delete metadata.error;
    }

    // Add remaining metadata
    if (Object.keys(metadata).length > 0) {
      msg += `\n  Metadata: ${JSON.stringify(metadata, null, 2)}`;
    }
  }

  return msg;
});

// Create logger instance
const logger = winston.createLogger({
  level: config.logging.level,
  format: winston.format.combine(
    winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss.SSS' }),
    winston.format.errors({ stack: true }),
    config.logging.format === 'json' ? winston.format.json() : customFormat
  ),
  transports: [
    // Console transport
    new winston.transports.Console({
      format: winston.format.combine(
        winston.format.colorize(),
        customFormat
      )
    })
  ]
});

// Add file transport if rotation is enabled
if (config.logging.rotateFiles) {
  logger.add(new winston.transports.File({
    filename: path.join(logDir, 'error.log'),
    level: 'error',
    maxsize: 5242880, // 5MB
    maxFiles: 5,
  }));

  logger.add(new winston.transports.File({
    filename: path.join(logDir, 'combined.log'),
    maxsize: 20971520, // 20MB
    maxFiles: 7,
  }));
}

/**
 * Log function entry with parameters
 */
export function logFunctionEntry(functionName, params = {}) {
  logger.debug(`→ Entering ${functionName}`, {
    function: functionName,
    params: sanitizeParams(params)
  });
}

/**
 * Log function exit with result
 */
export function logFunctionExit(functionName, result = null) {
  logger.debug(`← Exiting ${functionName}`, {
    function: functionName,
    result: sanitizeParams(result)
  });
}

/**
 * Log process start
 */
export function logProcessStart(processName, context = {}) {
  logger.info(`Starting process: ${processName}`, {
    process: processName,
    ...sanitizeParams(context)
  });
}

/**
 * Log process completion
 */
export function logProcessComplete(processName, result = {}) {
  logger.info(`Process completed: ${processName}`, {
    process: processName,
    ...sanitizeParams(result)
  });
}

/**
 * Log process error
 */
export function logProcessError(processName, error, context = {}) {
  logger.error(`Process failed: ${processName}`, {
    process: processName,
    error: {
      message: error.message,
      stack: error.stack,
      code: error.code,
      ...error
    },
    ...sanitizeParams(context)
  });
}

/**
 * Log API request
 */
export function logApiRequest(method, path, params = {}) {
  logger.info(`API Request: ${method} ${path}`, {
    type: 'api_request',
    method,
    path,
    ...sanitizeParams(params)
  });
}

/**
 * Log API response
 */
export function logApiResponse(method, path, statusCode, responseTime) {
  const level = statusCode >= 400 ? 'warn' : 'info';
  logger[level](`API Response: ${method} ${path} - ${statusCode} (${responseTime}ms)`, {
    type: 'api_response',
    method,
    path,
    statusCode,
    responseTime
  });
}

/**
 * Log transaction
 */
export function logTransaction(type, txHash, details = {}) {
  logger.info(`Transaction ${type}: ${txHash}`, {
    type: 'transaction',
    transactionType: type,
    txHash,
    ...sanitizeParams(details)
  });
}

/**
 * Log rate limit event
 */
export function logRateLimit(address, ip, reason) {
  logger.warn(`Rate limit exceeded`, {
    type: 'rate_limit',
    address,
    ip,
    reason
  });
}

/**
 * Log deployment event
 */
export function logDeployment(contractName, address, details = {}) {
  logger.info(`Contract deployed: ${contractName} at ${address}`, {
    type: 'deployment',
    contract: contractName,
    address,
    ...details
  });
}

/**
 * Log configuration change
 */
export function logConfigChange(setting, oldValue, newValue) {
  logger.info(`Configuration changed: ${setting}`, {
    type: 'config_change',
    setting,
    oldValue: sanitizeParams(oldValue),
    newValue: sanitizeParams(newValue)
  });
}

/**
 * Sanitize sensitive parameters before logging
 */
function sanitizeParams(params) {
  if (!params) return params;

  const sensitive = ['mnemonic', 'privateKey', 'password', 'secret', 'key'];

  if (typeof params === 'string') {
    return params;
  }

  if (typeof params !== 'object') {
    return params;
  }

  const sanitized = Array.isArray(params) ? [...params] : { ...params };

  for (const key in sanitized) {
    if (sensitive.some(s => key.toLowerCase().includes(s))) {
      sanitized[key] = '***REDACTED***';
    } else if (typeof sanitized[key] === 'object' && sanitized[key] !== null) {
      sanitized[key] = sanitizeParams(sanitized[key]);
    }
  }

  return sanitized;
}

// Export logger instance and helper functions
export default logger;

// Also export specific log levels for direct use
export const log = {
  error: (message, meta) => logger.error(message, meta),
  warn: (message, meta) => logger.warn(message, meta),
  info: (message, meta) => logger.info(message, meta),
  debug: (message, meta) => logger.debug(message, meta),
  verbose: (message, meta) => logger.verbose(message, meta),
};

// Export process tracking wrapper
export function withLogging(functionName, fn) {
  return async function(...args) {
    logFunctionEntry(functionName, args);

    try {
      const result = await fn.apply(this, args);
      logFunctionExit(functionName, result);
      return result;
    } catch (error) {
      logProcessError(functionName, error, { args });
      throw error;
    }
  };
}