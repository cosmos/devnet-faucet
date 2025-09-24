/**
 * Rate limiting service with SQLite storage and automatic cleanup
 */

import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import logger, { logProcessStart, logProcessComplete, logProcessError } from '../utils/logger.js';

class RateLimitService {
  constructor(rateLimitConfig) {
    this.config = rateLimitConfig;
    this.db = null;
    this.enabled = false;
  }

  /**
   * Initialize the rate limiting service
   */
  async initialize() {
    try {
      logProcessStart('RateLimitService.initialize');

      if (!this.config.enabled) {
        logger.info('Rate limiting is disabled');
        this.enabled = false;
        return false;
      }

      // Initialize database
      await this.initializeDatabase();

      this.enabled = true;

      logProcessComplete('RateLimitService.initialize', {
        perAddressLimit: this.config.perAddressLimit,
        perIpLimit: this.config.perIpLimit,
        windowMs: this.config.windowMs
      });

      return true;
    } catch (error) {
      logProcessError('RateLimitService.initialize', error);
      throw error;
    }
  }

  /**
   * Initialize SQLite database
   */
  async initializeDatabase() {
    try {
      const dbPath = this.config.database.path;
      const dbDir = path.dirname(dbPath);

      // Create directory if it doesn't exist
      if (!fs.existsSync(dbDir)) {
        fs.mkdirSync(dbDir, { recursive: true });
        logger.info(`Created database directory: ${dbDir}`);
      }

      // Open database connection
      this.db = new Database(dbPath);

      // Create tables
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS request_history (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          address TEXT NOT NULL,
          ip TEXT NOT NULL,
          timestamp INTEGER NOT NULL,
          tx_hash TEXT,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE INDEX IF NOT EXISTS idx_address_timestamp
        ON request_history(address, timestamp);

        CREATE INDEX IF NOT EXISTS idx_ip_timestamp
        ON request_history(ip, timestamp);

        CREATE INDEX IF NOT EXISTS idx_timestamp
        ON request_history(timestamp);
      `);

      logger.info(`Database initialized at ${dbPath}`);
    } catch (error) {
      logProcessError('RateLimitService.initializeDatabase', error);
      throw error;
    }
  }

  /**
   * Check if request is within rate limits
   */
  async checkLimit(address, ip) {
    try {
      if (!this.enabled) {
        return true;
      }

      logProcessStart('RateLimitService.checkLimit', { address, ip });

      const now = Date.now();
      const windowStart = now - this.config.windowMs;

      // Check per-address limit
      if (this.config.perAddressLimit > 0) {
        const addressCount = this.db.prepare(`
          SELECT COUNT(*) as count
          FROM request_history
          WHERE address = ? AND timestamp > ?
        `).get(address, windowStart);

        if (addressCount.count >= this.config.perAddressLimit) {
          logger.warn('Address rate limit exceeded', {
            address,
            count: addressCount.count,
            limit: this.config.perAddressLimit
          });
          logProcessComplete('RateLimitService.checkLimit', { allowed: false, reason: 'address_limit' });
          return false;
        }
      }

      // Check per-IP limit
      if (this.config.perIpLimit > 0) {
        const ipCount = this.db.prepare(`
          SELECT COUNT(*) as count
          FROM request_history
          WHERE ip = ? AND timestamp > ?
        `).get(ip, windowStart);

        if (ipCount.count >= this.config.perIpLimit) {
          logger.warn('IP rate limit exceeded', {
            ip,
            count: ipCount.count,
            limit: this.config.perIpLimit
          });
          logProcessComplete('RateLimitService.checkLimit', { allowed: false, reason: 'ip_limit' });
          return false;
        }
      }

      logProcessComplete('RateLimitService.checkLimit', { allowed: true });
      return true;
    } catch (error) {
      logProcessError('RateLimitService.checkLimit', error);
      // Allow request on error to prevent service disruption
      return true;
    }
  }

  /**
   * Record a successful request
   */
  async recordRequest(address, ip, txHash = null) {
    try {
      if (!this.enabled) {
        return;
      }

      logProcessStart('RateLimitService.recordRequest', { address, ip, txHash });

      const stmt = this.db.prepare(`
        INSERT INTO request_history (address, ip, timestamp, tx_hash)
        VALUES (?, ?, ?, ?)
      `);

      stmt.run(address, ip, Date.now(), txHash);

      logProcessComplete('RateLimitService.recordRequest');
    } catch (error) {
      logProcessError('RateLimitService.recordRequest', error);
      // Don't throw - this is not critical
    }
  }

  /**
   * Clean old records from database
   */
  async cleanOldRecords(cutoffTime) {
    try {
      if (!this.enabled || !this.db) {
        return 0;
      }

      logProcessStart('RateLimitService.cleanOldRecords', { cutoffTime });

      const result = this.db.prepare(`
        DELETE FROM request_history
        WHERE timestamp < ?
      `).run(cutoffTime);

      const deletedCount = result.changes;

      // Vacuum database to reclaim space
      if (deletedCount > 0) {
        this.db.exec('VACUUM');
      }

      logProcessComplete('RateLimitService.cleanOldRecords', { deletedCount });
      return deletedCount;
    } catch (error) {
      logProcessError('RateLimitService.cleanOldRecords', error);
      return 0;
    }
  }

  /**
   * Get statistics
   */
  async getStatistics() {
    try {
      if (!this.enabled || !this.db) {
        return { enabled: false };
      }

      logProcessStart('RateLimitService.getStatistics');

      const now = Date.now();
      const windowStart = now - this.config.windowMs;

      // Get total requests in window
      const totalRequests = this.db.prepare(`
        SELECT COUNT(*) as count
        FROM request_history
        WHERE timestamp > ?
      `).get(windowStart);

      // Get unique addresses in window
      const uniqueAddresses = this.db.prepare(`
        SELECT COUNT(DISTINCT address) as count
        FROM request_history
        WHERE timestamp > ?
      `).get(windowStart);

      // Get unique IPs in window
      const uniqueIPs = this.db.prepare(`
        SELECT COUNT(DISTINCT ip) as count
        FROM request_history
        WHERE timestamp > ?
      `).get(windowStart);

      // Get top requesters
      const topAddresses = this.db.prepare(`
        SELECT address, COUNT(*) as count
        FROM request_history
        WHERE timestamp > ?
        GROUP BY address
        ORDER BY count DESC
        LIMIT 10
      `).all(windowStart);

      const stats = {
        enabled: true,
        window: {
          duration: this.config.windowMs,
          start: new Date(windowStart).toISOString(),
          end: new Date(now).toISOString()
        },
        limits: {
          perAddress: this.config.perAddressLimit,
          perIP: this.config.perIpLimit
        },
        requests: {
          total: totalRequests.count,
          uniqueAddresses: uniqueAddresses.count,
          uniqueIPs: uniqueIPs.count
        },
        topAddresses
      };

      logProcessComplete('RateLimitService.getStatistics');
      return stats;
    } catch (error) {
      logProcessError('RateLimitService.getStatistics', error);
      throw error;
    }
  }

  /**
   * Close database connection
   */
  close() {
    if (this.db) {
      this.db.close();
      this.db = null;
      logger.info('Database connection closed');
    }
  }
}

export default RateLimitService;