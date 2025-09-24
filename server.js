/**
 * Multi-chain faucet server with modular architecture
 * Supports EVM and Cosmos chains with feature toggles
 */

import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';

// Import configuration and services
import ConfigManager from './src/ConfigManager.js';
import EVMService from './src/services/EVMService.js';
import CosmosService from './src/services/CosmosService.js';
import RateLimitService from './src/services/RateLimitService.js';
import SecureKeyManager from './src/SecureKeyManager.js';
import logRotation from './src/logRotation.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

class FaucetServer {
    constructor() {
        this.app = express();
        this.config = null;
        this.services = {};
        this.isInitialized = false;
    }

    /**
     * Initialize the faucet server
     */
    async initialize() {
        try {
            console.log('\n=== Initializing Faucet Server ===\n');

            // Load configuration
            await this.loadConfiguration();

            // Initialize key manager if needed
            if (this.requiresKeyManager()) {
                await this.initializeKeyManager();
            }

            // Initialize services based on configuration
            await this.initializeServices();

            // Set up Express middleware and routes
            this.setupExpress();
            this.setupRoutes();

            // Initialize monitoring if enabled
            if (this.config.features?.monitoring?.enabled) {
                this.setupMonitoring();
            }

            this.isInitialized = true;
            console.log('\n=== Faucet Server Initialized Successfully ===\n');

            return true;
        } catch (error) {
            console.error('Failed to initialize faucet server:', error);
            throw error;
        }
    }

    /**
     * Load configuration
     */
    async loadConfiguration() {
        // Determine configuration mode
        const preset = process.env.CONFIG_PRESET;
        const options = {};

        if (preset) {
            options.preset = preset;
            console.log(`Using configuration preset: ${preset}`);
        }

        // Initialize configuration
        this.config = await ConfigManager.initialize(options);
        this.featureConfig = ConfigManager.getFeatureConfig();

        console.log(`Network: ${this.config.blockchain.name} (${this.config.blockchain.type})`);
    }

    /**
     * Check if key manager is required
     */
    requiresKeyManager() {
        return this.featureConfig.isEnabled('evm') ||
               this.featureConfig.isEnabled('cosmos');
    }

    /**
     * Initialize secure key manager
     */
    async initializeKeyManager() {
        this.keyManager = new SecureKeyManager();
        await this.keyManager.initialize();
        console.log('Key manager initialized');
    }

    /**
     * Initialize services
     */
    async initializeServices() {
        // Initialize EVM service
        if (this.featureConfig.isEnabled('evm')) {
            this.services.evm = new EVMService(this.config, this.keyManager);
            await this.services.evm.initialize();
        }

        // Initialize Cosmos service
        if (this.featureConfig.isEnabled('cosmos')) {
            this.services.cosmos = new CosmosService(this.config, this.keyManager);
            await this.services.cosmos.initialize();
        }

        // Initialize rate limiting service
        if (this.featureConfig.isEnabled('rateLimiting')) {
            this.services.rateLimit = new RateLimitService(this.config);
            await this.services.rateLimit.initialize();
        }

        console.log('Services initialized:', Object.keys(this.services).join(', '));
    }

    /**
     * Set up Express middleware
     */
    setupExpress() {
        // CORS configuration
        const corsOptions = this.getCorsOptions();
        this.app.use(cors(corsOptions));

        // Body parsing
        this.app.use(express.json());
        this.app.use(express.urlencoded({ extended: true }));

        // Static files for UI (if enabled)
        if (this.featureConfig.isEnabled('ui')) {
            if (process.env.NODE_ENV === 'production') {
                this.app.use(express.static(path.join(__dirname, 'dist')));
            }
        }

        // Request logging
        if (this.featureConfig.isEnabled('monitoring')) {
            this.app.use((req, res, next) => {
                const start = Date.now();
                res.on('finish', () => {
                    const duration = Date.now() - start;
                    console.log(`${req.method} ${req.path} - ${res.statusCode} (${duration}ms)`);
                });
                next();
            });
        }
    }

    /**
     * Get CORS options based on environment
     */
    getCorsOptions() {
        if (process.env.NODE_ENV === 'development') {
            return { origin: true };
        }

        const allowedOrigins = process.env.ALLOWED_ORIGINS ?
            process.env.ALLOWED_ORIGINS.split(',') :
            ['http://localhost:3000', 'http://localhost:8088'];

        return {
            origin: (origin, callback) => {
                if (!origin || allowedOrigins.includes(origin)) {
                    callback(null, true);
                } else {
                    callback(new Error('Not allowed by CORS'));
                }
            },
            credentials: true
        };
    }

    /**
     * Set up API routes
     */
    setupRoutes() {
        // Health check endpoint
        this.app.get('/health', async (req, res) => {
            const health = await this.getHealthStatus();
            const statusCode = health.healthy ? 200 : 503;
            res.status(statusCode).json(health);
        });

        // Configuration endpoint for frontend
        this.app.get('/config.json', (req, res) => {
            const frontendConfig = ConfigManager.exportForFrontend();
            res.json(frontendConfig);
        });

        // Main faucet endpoint
        this.app.get('/send/:address', async (req, res) => {
            await this.handleFaucetRequest(req, res);
        });

        this.app.post('/send', async (req, res) => {
            req.params.address = req.body.address;
            await this.handleFaucetRequest(req, res);
        });

        // Balance endpoints
        if (this.featureConfig.isEnabled('evm')) {
            this.app.get('/balance/evm', async (req, res) => {
                await this.handleEVMBalance(req, res);
            });
        }

        if (this.featureConfig.isEnabled('cosmos')) {
            this.app.get('/balance/cosmos', async (req, res) => {
                await this.handleCosmosBalance(req, res);
            });
        }

        // Statistics endpoint (if rate limiting is enabled)
        if (this.featureConfig.isEnabled('rateLimiting')) {
            this.app.get('/stats', async (req, res) => {
                const stats = await this.services.rateLimit.getStatistics();
                res.json(stats);
            });
        }

        // UI route (if enabled)
        if (this.featureConfig.isEnabled('ui')) {
            this.app.get('*', (req, res) => {
                if (process.env.NODE_ENV === 'production') {
                    res.sendFile(path.join(__dirname, 'dist', 'index.html'));
                } else {
                    res.json({ message: 'UI is enabled but not built. Run npm run build for production.' });
                }
            });
        }
    }

    /**
     * Handle faucet request
     */
    async handleFaucetRequest(req, res) {
        const { address } = req.params;
        const clientIp = this.getClientIp(req);

        try {
            // Validate address
            if (!address) {
                return res.status(400).json({
                    success: false,
                    error: 'Address is required'
                });
            }

            // Determine address type
            const addressType = this.detectAddressType(address);
            if (!addressType) {
                return res.status(400).json({
                    success: false,
                    error: 'Invalid address format'
                });
            }

            // Check if the service for this address type is enabled
            if (!this.services[addressType]?.isEnabled()) {
                return res.status(503).json({
                    success: false,
                    error: `${addressType.toUpperCase()} service is not enabled`
                });
            }

            // Check rate limits
            if (this.services.rateLimit?.isEnabled()) {
                const limitCheck = await this.services.rateLimit.checkLimit(address, clientIp);
                if (!limitCheck.allowed) {
                    return res.status(429).json({
                        success: false,
                        error: limitCheck.reason,
                        nextAllowedIn: limitCheck.nextAllowedIn,
                        nextAllowedAt: limitCheck.nextAllowedAt
                    });
                }
            }

            // Process the distribution
            let result;
            if (addressType === 'evm') {
                result = await this.distributeEVMTokens(address);
            } else if (addressType === 'cosmos') {
                result = await this.distributeCosmosTokens(address);
            }

            // Record successful request
            if (this.services.rateLimit?.isEnabled()) {
                await this.services.rateLimit.recordRequest(
                    address,
                    clientIp,
                    result.totalAmount,
                    result.txHash,
                    true
                );
            }

            res.json({
                success: true,
                ...result
            });

        } catch (error) {
            console.error('Faucet request failed:', error);

            // Record failed request
            if (this.services.rateLimit?.isEnabled()) {
                await this.services.rateLimit.recordRequest(
                    address,
                    clientIp,
                    null,
                    null,
                    false,
                    error.message
                );
            }

            res.status(500).json({
                success: false,
                error: error.message || 'Internal server error'
            });
        }
    }

    /**
     * Distribute EVM tokens
     */
    async distributeEVMTokens(address) {
        const tokens = this.config.blockchain.tx.amounts.filter(t => t.type !== 'cosmos-native');

        if (tokens.length === 0) {
            throw new Error('No EVM tokens configured');
        }

        // Use atomic multi-send if available and multiple tokens
        if (this.featureConfig.isEnabled('evm.atomicMultiSend') && tokens.length > 1) {
            const result = await this.services.evm.sendMultipleTokens(address, tokens);
            return {
                txHash: result.txHash,
                blockNumber: result.blockNumber,
                gasUsed: result.gasUsed,
                tokens: tokens.map(t => ({
                    symbol: t.symbol,
                    amount: t.amount
                })),
                totalAmount: tokens.length
            };
        }

        // Send tokens individually
        const results = [];
        for (const token of tokens) {
            if (token.address) {
                // ERC-20 token
                const result = await this.services.evm.sendERC20Token(
                    token.address,
                    address,
                    token.amount,
                    token.decimals
                );
                results.push({
                    symbol: token.symbol,
                    amount: token.amount,
                    txHash: result.txHash
                });
            }
        }

        // Also send native tokens if configured
        const nativeToken = this.featureConfig.tokens?.native;
        if (nativeToken && nativeToken.amount) {
            const result = await this.services.evm.sendNativeTokens(address, nativeToken.amount);
            results.push({
                symbol: nativeToken.symbol,
                amount: nativeToken.amount,
                txHash: result.txHash
            });
        }

        return {
            txHash: results[0]?.txHash,
            tokens: results,
            totalAmount: results.length
        };
    }

    /**
     * Distribute Cosmos tokens
     */
    async distributeCosmosTokens(address) {
        const tokens = this.config.blockchain.tx.amounts.filter(t => t.type === 'cosmos-native');

        if (tokens.length === 0) {
            throw new Error('No Cosmos tokens configured');
        }

        const amounts = tokens.map(t => ({
            denom: t.denom,
            amount: t.amount.toString()
        }));

        const result = await this.services.cosmos.sendTokens(address, amounts);

        return {
            txHash: result.txHash,
            height: result.height,
            tokens: tokens.map(t => ({
                denom: t.denom,
                amount: t.amount
            })),
            totalAmount: tokens.length
        };
    }

    /**
     * Handle EVM balance request
     */
    async handleEVMBalance(req, res) {
        try {
            const balance = await this.services.evm.getNativeBalance();
            const tokens = [];

            // Get ERC-20 balances
            for (const token of this.config.blockchain.tx.amounts) {
                if (token.address && token.type !== 'cosmos-native') {
                    const tokenBalance = await this.services.evm.getTokenBalance(token.address);
                    tokens.push({
                        symbol: token.symbol,
                        balance: tokenBalance.toString(),
                        decimals: token.decimals
                    });
                }
            }

            res.json({
                native: balance.toString(),
                tokens,
                address: this.keyManager.getEvmAddress()
            });
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    }

    /**
     * Handle Cosmos balance request
     */
    async handleCosmosBalance(req, res) {
        try {
            const balances = await this.services.cosmos.getAllBalances();
            res.json({
                balances,
                address: this.keyManager.getCosmosAddress()
            });
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    }

    /**
     * Detect address type
     */
    detectAddressType(address) {
        if (/^0x[a-fA-F0-9]{40}$/.test(address)) {
            return 'evm';
        }
        if (address.startsWith('cosmos') || address.startsWith(this.config.blockchain.sender.option?.prefix)) {
            return 'cosmos';
        }
        return null;
    }

    /**
     * Get client IP address
     */
    getClientIp(req) {
        return req.headers['x-forwarded-for']?.split(',')[0] ||
               req.headers['x-real-ip'] ||
               req.connection.remoteAddress ||
               req.ip;
    }

    /**
     * Set up monitoring
     */
    setupMonitoring() {
        if (this.featureConfig.isEnabled('monitoring.logRotation')) {
            logRotation.initialize();
        }

        // Periodic health checks
        setInterval(async () => {
            const health = await this.getHealthStatus();
            if (!health.healthy) {
                console.error('Health check failed:', health);
            }
        }, 60000); // Every minute
    }

    /**
     * Get health status
     */
    async getHealthStatus() {
        const status = {
            healthy: true,
            timestamp: new Date().toISOString(),
            services: {}
        };

        // Check each service
        for (const [name, service] of Object.entries(this.services)) {
            if (service.healthCheck) {
                status.services[name] = await service.healthCheck();
                if (!status.services[name].healthy) {
                    status.healthy = false;
                }
            }
        }

        return status;
    }

    /**
     * Start the server
     */
    async start() {
        if (!this.isInitialized) {
            await this.initialize();
        }

        const port = this.config.port || 8088;
        this.server = this.app.listen(port, () => {
            console.log(`\n🚀 Faucet server running on port ${port}`);
            console.log(`   Network: ${this.config.blockchain.name}`);
            console.log(`   Type: ${this.config.blockchain.type}`);

            if (this.services.evm?.isEnabled()) {
                console.log(`   EVM Address: ${this.keyManager.getEvmAddress()}`);
            }
            if (this.services.cosmos?.isEnabled()) {
                console.log(`   Cosmos Address: ${this.keyManager.getCosmosAddress()}`);
            }

            console.log(`\n   Visit http://localhost:${port} to access the faucet\n`);
        });

        return this.server;
    }

    /**
     * Stop the server
     */
    async stop() {
        console.log('Shutting down faucet server...');

        // Close services
        for (const service of Object.values(this.services)) {
            if (service.close) {
                await service.close();
            }
        }

        // Close server
        if (this.server) {
            await new Promise((resolve) => {
                this.server.close(resolve);
            });
        }

        console.log('Faucet server stopped');
    }
}

// Create and start server
const faucetServer = new FaucetServer();

// Handle graceful shutdown
process.on('SIGINT', async () => {
    await faucetServer.stop();
    process.exit(0);
});

process.on('SIGTERM', async () => {
    await faucetServer.stop();
    process.exit(0);
});

// Start server if running directly
if (import.meta.url === `file://${process.argv[1]}`) {
    faucetServer.start().catch((error) => {
        console.error('Failed to start server:', error);
        process.exit(1);
    });
}

export default faucetServer;