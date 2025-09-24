/**
 * Faucet API Server
 * Serves API endpoints only, frontend is served separately by Vite
 */

import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';

// Import configuration and services
import configManager from '../src/ConfigManager.js';
import EVMService from '../src/services/EVMService.js';
import CosmosService from '../src/services/CosmosService.js';
import RateLimitService from '../src/services/RateLimitService.js';
import SecureKeyManager from '../src/SecureKeyManager.js';
import logger, {
  logApiRequest,
  logApiResponse,
  logProcessStart,
  logProcessComplete,
  logProcessError,
  logTransaction,
  logRateLimit
} from '../src/utils/logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

class FaucetAPI {
  constructor() {
    this.app = express();
    this.config = null;
    this.services = {};
    this.keyManager = null;
  }

  /**
   * Start the API server
   */
  async start() {
    try {
      logProcessStart('FaucetAPI.start');

      // Initialize configuration
      await this.initializeConfig();

      // Initialize services
      await this.initializeServices();

      // Setup Express middleware and routes
      this.setupMiddleware();
      this.setupRoutes();
      this.setupErrorHandling();

      // Start database cleanup if enabled
      if (this.config.faucet.rateLimit.enabled) {
        this.startDatabaseCleanup();
      }

      // Start server
      const port = this.config.app.port;
      this.app.listen(port, () => {
        logProcessComplete('FaucetAPI.start', { port });
        logger.info(`Faucet API server running on port ${port}`);
      });

    } catch (error) {
      logProcessError('FaucetAPI.start', error);
      process.exit(1);
    }
  }

  /**
   * Initialize configuration
   */
  async initializeConfig() {
    try {
      logProcessStart('FaucetAPI.initializeConfig');

      this.config = await configManager.initialize();

      logProcessComplete('FaucetAPI.initializeConfig', {
        network: this.config.network.name,
        chainId: this.config.network.chainId,
        features: {
          evm: this.config.network.features.evm,
          cosmos: this.config.network.features.cosmos
        }
      });
    } catch (error) {
      logProcessError('FaucetAPI.initializeConfig', error);
      throw error;
    }
  }

  /**
   * Initialize services
   */
  async initializeServices() {
    try {
      logProcessStart('FaucetAPI.initializeServices');

      // Initialize key manager
      if (this.config.network.features.evm || this.config.network.features.cosmos) {
        this.keyManager = new SecureKeyManager();
        await this.keyManager.initialize();
        logger.info('Key manager initialized', {
          evmAddress: this.keyManager.getEvmAddress(),
          cosmosAddress: this.config.network.features.cosmos ? this.keyManager.getCosmosAddress() : null
        });
      }

      // Initialize EVM service
      if (this.config.network.features.evm) {
        this.services.evm = new EVMService(this.config, this.keyManager);
        await this.services.evm.initialize();
        logger.info('EVM service initialized');
      }

      // Initialize Cosmos service
      if (this.config.network.features.cosmos) {
        this.services.cosmos = new CosmosService(this.config, this.keyManager);
        await this.services.cosmos.initialize();
        logger.info('Cosmos service initialized');
      }

      // Initialize rate limiting
      if (this.config.faucet.rateLimit.enabled) {
        this.services.rateLimit = new RateLimitService(this.config.faucet.rateLimit);
        await this.services.rateLimit.initialize();
        logger.info('Rate limiting service initialized');
      }

      logProcessComplete('FaucetAPI.initializeServices');
    } catch (error) {
      logProcessError('FaucetAPI.initializeServices', error);
      throw error;
    }
  }

  /**
   * Setup Express middleware
   */
  setupMiddleware() {
    // CORS configuration
    const corsOptions = {
      origin: this.config.app.corsOrigins,
      credentials: this.config.security.cors.credentials,
      methods: this.config.security.cors.methods,
      allowedHeaders: this.config.security.cors.allowedHeaders
    };
    this.app.use(cors(corsOptions));

    // Body parsing
    this.app.use(express.json());
    this.app.use(express.urlencoded({ extended: true }));

    // Request logging
    this.app.use((req, res, next) => {
      const startTime = Date.now();
      logApiRequest(req.method, req.path, {
        ip: req.ip,
        userAgent: req.get('user-agent')
      });

      res.on('finish', () => {
        const responseTime = Date.now() - startTime;
        logApiResponse(req.method, req.path, res.statusCode, responseTime);
      });

      next();
    });
  }

  /**
   * Setup API routes
   */
  setupRoutes() {
    // Health check
    this.app.get('/health', (req, res) => {
      res.json({
        status: 'healthy',
        uptime: process.uptime(),
        timestamp: new Date().toISOString()
      });
    });

    // Configuration endpoint for frontend
    this.app.get('/api/config', (req, res) => {
      res.json(configManager.exportForFrontend());
    });

    // Token request endpoint
    this.app.get('/api/send/:address', async (req, res) => {
      try {
        const { address } = req.params;
        const ip = req.ip || req.connection.remoteAddress;

        logProcessStart('TokenRequest', { address, ip });

        // Check rate limiting
        if (this.services.rateLimit) {
          const allowed = await this.services.rateLimit.checkLimit(address, ip);
          if (!allowed) {
            logRateLimit(address, ip, 'Rate limit exceeded');
            return res.status(429).json({
              error: 'Rate limit exceeded. Please try again later.',
              retryAfter: this.config.faucet.rateLimit.windowMs
            });
          }
        }

        // Determine address type and send tokens
        let result;
        if (address.startsWith('0x') && address.length === 42) {
          // EVM address
          if (!this.services.evm) {
            return res.status(400).json({ error: 'EVM support not enabled' });
          }
          result = await this.services.evm.sendTokens(address);
        } else if (address.startsWith('cosmos1') && address.length === 45) {
          // Cosmos address
          if (!this.services.cosmos) {
            return res.status(400).json({ error: 'Cosmos support not enabled' });
          }
          result = await this.services.cosmos.sendTokens(address);
        } else {
          return res.status(400).json({ error: 'Invalid address format' });
        }

        // Log successful transaction
        logTransaction('faucet_distribution', result.txHash, {
          recipient: address,
          tokens: result.tokens,
          network: result.network
        });

        // Record in rate limit database
        if (this.services.rateLimit) {
          await this.services.rateLimit.recordRequest(address, ip, result.txHash);
        }

        logProcessComplete('TokenRequest', { txHash: result.txHash });

        res.json({
          success: true,
          ...result
        });

      } catch (error) {
        logProcessError('TokenRequest', error, { address: req.params.address });
        res.status(500).json({
          error: 'Failed to send tokens',
          message: error.message
        });
      }
    });

    // POST endpoint for token requests
    this.app.post('/api/send', async (req, res) => {
      req.params.address = req.body.address;
      return this.app._router.handle(req, res);
    });

    // Balance check endpoints
    this.app.get('/api/balance/evm', async (req, res) => {
      try {
        if (!this.services.evm) {
          return res.status(400).json({ error: 'EVM support not enabled' });
        }
        const balance = await this.services.evm.getBalance();
        res.json(balance);
      } catch (error) {
        logger.error('Failed to get EVM balance', { error });
        res.status(500).json({ error: 'Failed to get balance' });
      }
    });

    this.app.get('/api/balance/cosmos', async (req, res) => {
      try {
        if (!this.services.cosmos) {
          return res.status(400).json({ error: 'Cosmos support not enabled' });
        }
        const balance = await this.services.cosmos.getBalance();
        res.json(balance);
      } catch (error) {
        logger.error('Failed to get Cosmos balance', { error });
        res.status(500).json({ error: 'Failed to get balance' });
      }
    });

    // Statistics endpoint
    this.app.get('/api/stats', async (req, res) => {
      try {
        if (!this.services.rateLimit) {
          return res.status(400).json({ error: 'Statistics not available' });
        }
        const stats = await this.services.rateLimit.getStatistics();
        res.json(stats);
      } catch (error) {
        logger.error('Failed to get statistics', { error });
        res.status(500).json({ error: 'Failed to get statistics' });
      }
    });
  }

  /**
   * Setup error handling
   */
  setupErrorHandling() {
    // 404 handler
    this.app.use((req, res) => {
      res.status(404).json({ error: 'Endpoint not found' });
    });

    // Global error handler
    this.app.use((err, req, res, next) => {
      logProcessError('UnhandledError', err, {
        method: req.method,
        path: req.path
      });

      res.status(500).json({
        error: 'Internal server error',
        message: process.env.NODE_ENV === 'development' ? err.message : undefined
      });
    });
  }

  /**
   * Start database cleanup routine
   */
  startDatabaseCleanup() {
    const cleanupInterval = this.config.faucet.rateLimit.database.cleanupInterval;
    const retentionDays = this.config.faucet.rateLimit.database.retentionDays;

    setInterval(async () => {
      try {
        logProcessStart('DatabaseCleanup');

        const cutoffTime = Date.now() - (retentionDays * 24 * 60 * 60 * 1000);
        const deleted = await this.services.rateLimit.cleanOldRecords(cutoffTime);

        logProcessComplete('DatabaseCleanup', { deletedRecords: deleted });
      } catch (error) {
        logProcessError('DatabaseCleanup', error);
      }
    }, cleanupInterval);

    logger.info('Database cleanup scheduled', {
      interval: cleanupInterval,
      retentionDays
    });
  }
}

// Start the server
const api = new FaucetAPI();
api.start();