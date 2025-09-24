/**
 * Rate limiting service with configurable rules and SQLite storage
 * Can be completely disabled via feature toggles
 */

import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';

class RateLimitService {
    constructor(config) {
        this.config = config;
        this.db = null;
        this.enabled = false;
        this.limits = {};
    }

    /**
     * Initialize the rate limiting service
     */
    async initialize() {
        // Check if rate limiting is enabled
        if (!this.config.features?.rateLimiting?.enabled) {
            console.log('Rate limiting disabled by configuration');
            this.enabled = false;
            return false;
        }

        try {
            // Set up limits from configuration
            this.limits = {
                perAddress: this.config.features.rateLimiting.perAddress ?
                    (this.config.blockchain.limit?.address || 1) : null,
                perIP: this.config.features.rateLimiting.perIP ?
                    (this.config.blockchain.limit?.ip || 10) : null,
                windowMs: this.config.blockchain.limit?.window || 86400000, // 24 hours default
                ...this.config.features.rateLimiting.customLimits
            };

            // Initialize database if needed
            if (this.config.db?.path) {
                await this.initializeDatabase();
            }

            this.enabled = true;
            console.log('Rate limiting service initialized');
            this.logLimits();

            return true;
        } catch (error) {
            console.error('Failed to initialize rate limiting:', error);
            this.enabled = false;
            return false;
        }
    }

    /**
     * Initialize SQLite database
     */
    async initializeDatabase() {
        const dbPath = this.config.db.path;
        const dbDir = path.dirname(dbPath);

        // Create directory if it doesn't exist
        if (!fs.existsSync(dbDir)) {
            fs.mkdirSync(dbDir, { recursive: true });
        }

        // Open database
        this.db = new Database(dbPath);

        // Create tables
        this.db.exec(`
            CREATE TABLE IF NOT EXISTS request_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                address TEXT,
                ip TEXT,
                timestamp INTEGER,
                amount TEXT,
                tx_hash TEXT,
                success BOOLEAN,
                error_message TEXT
            );

            CREATE INDEX IF NOT EXISTS idx_address_timestamp
            ON request_history(address, timestamp);

            CREATE INDEX IF NOT EXISTS idx_ip_timestamp
            ON request_history(ip, timestamp);

            -- Clean up old records table
            CREATE TABLE IF NOT EXISTS cleanup_log (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                timestamp INTEGER,
                records_deleted INTEGER
            );
        `);

        // Prepare statements for better performance
        this.prepareStatements();

        // Schedule periodic cleanup
        this.scheduleCleanup();

        console.log('Rate limit database initialized:', dbPath);
    }

    /**
     * Prepare SQL statements for reuse
     */
    prepareStatements() {
        this.statements = {
            insert: this.db.prepare(`
                INSERT INTO request_history
                (address, ip, timestamp, amount, tx_hash, success, error_message)
                VALUES (?, ?, ?, ?, ?, ?, ?)
            `),

            countByAddress: this.db.prepare(`
                SELECT COUNT(*) as count
                FROM request_history
                WHERE address = ? AND timestamp > ?
            `),

            countByIP: this.db.prepare(`
                SELECT COUNT(*) as count
                FROM request_history
                WHERE ip = ? AND timestamp > ?
            `),

            getRecentByAddress: this.db.prepare(`
                SELECT * FROM request_history
                WHERE address = ?
                ORDER BY timestamp DESC
                LIMIT 10
            `),

            getRecentByIP: this.db.prepare(`
                SELECT * FROM request_history
                WHERE ip = ?
                ORDER BY timestamp DESC
                LIMIT 10
            `),

            cleanup: this.db.prepare(`
                DELETE FROM request_history
                WHERE timestamp < ?
            `),

            getStats: this.db.prepare(`
                SELECT
                    COUNT(*) as total_requests,
                    COUNT(DISTINCT address) as unique_addresses,
                    COUNT(DISTINCT ip) as unique_ips,
                    SUM(CASE WHEN success = 1 THEN 1 ELSE 0 END) as successful_requests,
                    MIN(timestamp) as oldest_record,
                    MAX(timestamp) as newest_record
                FROM request_history
                WHERE timestamp > ?
            `)
        };
    }

    /**
     * Check if request is allowed
     */
    async checkLimit(address, ip) {
        if (!this.enabled) {
            return { allowed: true, reason: 'Rate limiting disabled' };
        }

        const now = Date.now();
        const windowStart = now - this.limits.windowMs;

        // Check address limit
        if (this.limits.perAddress && address) {
            const addressCount = this.statements.countByAddress.get(
                address.toLowerCase(),
                windowStart
            );

            if (addressCount.count >= this.limits.perAddress) {
                const nextAllowed = this.getNextAllowedTime(address, 'address');
                return {
                    allowed: false,
                    reason: `Address limit exceeded (${this.limits.perAddress} per ${this.formatDuration(this.limits.windowMs)})`,
                    limit: this.limits.perAddress,
                    used: addressCount.count,
                    nextAllowedIn: nextAllowed - now,
                    nextAllowedAt: new Date(nextAllowed).toISOString()
                };
            }
        }

        // Check IP limit
        if (this.limits.perIP && ip) {
            const ipCount = this.statements.countByIP.get(ip, windowStart);

            if (ipCount.count >= this.limits.perIP) {
                const nextAllowed = this.getNextAllowedTime(ip, 'ip');
                return {
                    allowed: false,
                    reason: `IP limit exceeded (${this.limits.perIP} per ${this.formatDuration(this.limits.windowMs)})`,
                    limit: this.limits.perIP,
                    used: ipCount.count,
                    nextAllowedIn: nextAllowed - now,
                    nextAllowedAt: new Date(nextAllowed).toISOString()
                };
            }
        }

        return {
            allowed: true,
            reason: 'Within limits'
        };
    }

    /**
     * Record a request
     */
    async recordRequest(address, ip, amount = null, txHash = null, success = true, errorMessage = null) {
        if (!this.enabled || !this.db) {
            return;
        }

        try {
            this.statements.insert.run(
                address?.toLowerCase() || null,
                ip || null,
                Date.now(),
                amount?.toString() || null,
                txHash || null,
                success ? 1 : 0,
                errorMessage || null
            );
        } catch (error) {
            console.error('Failed to record request:', error);
        }
    }

    /**
     * Get next allowed time for an identifier
     */
    getNextAllowedTime(identifier, type) {
        const windowStart = Date.now() - this.limits.windowMs;

        let oldestRequest;
        if (type === 'address') {
            oldestRequest = this.db.prepare(
                'SELECT MIN(timestamp) as timestamp FROM request_history WHERE address = ? AND timestamp > ?'
            ).get(identifier.toLowerCase(), windowStart);
        } else {
            oldestRequest = this.db.prepare(
                'SELECT MIN(timestamp) as timestamp FROM request_history WHERE ip = ? AND timestamp > ?'
            ).get(identifier, windowStart);
        }

        if (oldestRequest?.timestamp) {
            return oldestRequest.timestamp + this.limits.windowMs;
        }

        return Date.now() + this.limits.windowMs;
    }

    /**
     * Get request history for an address
     */
    async getAddressHistory(address) {
        if (!this.enabled || !this.db) {
            return [];
        }

        try {
            return this.statements.getRecentByAddress.all(address.toLowerCase());
        } catch (error) {
            console.error('Failed to get address history:', error);
            return [];
        }
    }

    /**
     * Get request history for an IP
     */
    async getIPHistory(ip) {
        if (!this.enabled || !this.db) {
            return [];
        }

        try {
            return this.statements.getRecentByIP.all(ip);
        } catch (error) {
            console.error('Failed to get IP history:', error);
            return [];
        }
    }

    /**
     * Get statistics
     */
    async getStatistics(periodMs = 86400000) {
        if (!this.enabled || !this.db) {
            return null;
        }

        try {
            const windowStart = Date.now() - periodMs;
            const stats = this.statements.getStats.get(windowStart);

            return {
                ...stats,
                period: this.formatDuration(periodMs),
                enabled: this.enabled,
                limits: this.limits
            };
        } catch (error) {
            console.error('Failed to get statistics:', error);
            return null;
        }
    }

    /**
     * Clean up old records
     */
    async cleanup() {
        if (!this.enabled || !this.db) {
            return;
        }

        try {
            // Keep records for 2x the window period for analysis
            const cutoff = Date.now() - (this.limits.windowMs * 2);
            const result = this.statements.cleanup.run(cutoff);

            if (result.changes > 0) {
                console.log(`Cleaned up ${result.changes} old rate limit records`);

                // Log cleanup
                this.db.prepare(
                    'INSERT INTO cleanup_log (timestamp, records_deleted) VALUES (?, ?)'
                ).run(Date.now(), result.changes);
            }

            return result.changes;
        } catch (error) {
            console.error('Failed to cleanup old records:', error);
            return 0;
        }
    }

    /**
     * Schedule periodic cleanup
     */
    scheduleCleanup() {
        // Run cleanup every hour
        setInterval(() => {
            this.cleanup();
        }, 3600000); // 1 hour

        // Also run cleanup on startup
        setTimeout(() => {
            this.cleanup();
        }, 10000); // 10 seconds after startup
    }

    /**
     * Format duration for display
     */
    formatDuration(ms) {
        const hours = Math.floor(ms / 3600000);
        const minutes = Math.floor((ms % 3600000) / 60000);

        if (hours > 0) {
            return `${hours} hour${hours !== 1 ? 's' : ''}`;
        }
        return `${minutes} minute${minutes !== 1 ? 's' : ''}`;
    }

    /**
     * Log current limits
     */
    logLimits() {
        console.log('Rate limits configured:');
        if (this.limits.perAddress) {
            console.log(`  - Per address: ${this.limits.perAddress} per ${this.formatDuration(this.limits.windowMs)}`);
        }
        if (this.limits.perIP) {
            console.log(`  - Per IP: ${this.limits.perIP} per ${this.formatDuration(this.limits.windowMs)}`);
        }
        if (Object.keys(this.limits).length === 2) {
            console.log('  - No limits configured');
        }
    }

    /**
     * Check if service is enabled
     */
    isEnabled() {
        return this.enabled;
    }

    /**
     * Temporarily bypass rate limiting (for testing)
     */
    bypass(duration = 60000) {
        if (process.env.NODE_ENV !== 'development') {
            console.warn('Rate limit bypass only available in development mode');
            return false;
        }

        const originalEnabled = this.enabled;
        this.enabled = false;
        console.log(`Rate limiting bypassed for ${duration}ms`);

        setTimeout(() => {
            this.enabled = originalEnabled;
            console.log('Rate limiting re-enabled');
        }, duration);

        return true;
    }

    /**
     * Close database connection
     */
    close() {
        if (this.db) {
            this.db.close();
            this.db = null;
        }
        this.enabled = false;
    }

    /**
     * Health check
     */
    async healthCheck() {
        if (!this.enabled) {
            return { healthy: true, enabled: false, reason: 'Rate limiting disabled' };
        }

        try {
            // Test database connection
            if (this.db) {
                const count = this.db.prepare('SELECT COUNT(*) as count FROM request_history').get();
                return {
                    healthy: true,
                    enabled: true,
                    totalRecords: count.count,
                    limits: this.limits
                };
            }

            return {
                healthy: true,
                enabled: true,
                limits: this.limits,
                storage: 'memory'
            };
        } catch (error) {
            return {
                healthy: false,
                enabled: this.enabled,
                error: error.message
            };
        }
    }
}

export default RateLimitService;