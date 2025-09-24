/**
 * Configuration Manager for multi-chain faucet deployment
 * Centralizes all configuration management with feature toggles
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';
import FeatureConfig from './FeatureConfig.js';
import TokenConfigLoader from './TokenConfigLoader.js';
import SecureKeyManager from './SecureKeyManager.js';
import { stringToPath } from '@cosmjs/crypto';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

class ConfigManager {
    constructor() {
        this.featureConfig = null;
        this.tokenLoader = null;
        this.secureKeyManager = null;
        this.config = null;
        this.initialized = false;
    }

    /**
     * Initialize configuration from environment or preset
     */
    async initialize(options = {}) {
        try {
            // Load feature configuration
            if (options.preset) {
                console.log(`Loading preset configuration: ${options.preset}`);
                this.featureConfig = FeatureConfig.loadPreset(options.preset, options.overrides || {});
            } else if (options.config) {
                this.featureConfig = new FeatureConfig(options.config);
            } else {
                // Load from environment variables
                this.featureConfig = FeatureConfig.fromEnv();
            }

            // Build main configuration
            this.config = this.buildConfiguration();

            // Initialize secure key manager if needed
            if (this.requiresKeys()) {
                this.secureKeyManager = new SecureKeyManager();
                await this.secureKeyManager.initialize();
                this.attachKeyManagement();
            }

            // Load token configuration if EVM or Cosmos tokens are enabled
            if (this.featureConfig.isEnabled('evm') || this.featureConfig.isEnabled('cosmos')) {
                await this.loadTokenConfiguration();
            }

            this.initialized = true;
            console.log('Configuration manager initialized successfully');
            this.logEnabledFeatures();

            return this.config;
        } catch (error) {
            console.error('Failed to initialize configuration:', error);
            throw error;
        }
    }

    /**
     * Build main configuration object from feature config
     */
    buildConfiguration() {
        const features = this.featureConfig.features;
        const network = this.featureConfig.network;
        const endpoints = this.featureConfig.endpoints;

        const config = {
            port: process.env.PORT || 8088,

            db: features.rateLimiting.enabled ? {
                path: process.env.DB_PATH || '.faucet/history.db'
            } : null,

            project: {
                name: process.env.PROJECT_NAME || `${network.name} Faucet`,
                logo: process.env.PROJECT_LOGO || 'https://raw.githubusercontent.com/cosmos/chain-registry/master/cosmoshub/images/atom.svg',
                deployer: process.env.PROJECT_DEPLOYER || 'Devnet Team'
            },

            blockchain: {
                name: network.name,
                type: network.type,
                ids: {},
                endpoints: {},
                contracts: {},
                sender: {},
                tx: {
                    amounts: [],
                    fee: {}
                },
                limit: {}
            },

            features: this.featureConfig.features
        };

        // Configure blockchain IDs
        if (features.evm.enabled) {
            config.blockchain.ids.chainId = network.chainId;
        }
        if (features.cosmos.enabled) {
            config.blockchain.ids.cosmosChainId = network.cosmosChainId;
        }

        // Configure endpoints
        if (features.evm.enabled && endpoints.rpc) {
            config.blockchain.endpoints.evm_endpoint = endpoints.rpc;
            config.blockchain.endpoints.evm_websocket = endpoints.websocket;
            config.blockchain.endpoints.evm_explorer = endpoints.explorer;
        }

        if (features.cosmos.enabled) {
            config.blockchain.endpoints.rpc_endpoint = endpoints.cosmos.rpc;
            config.blockchain.endpoints.rest_endpoint = endpoints.cosmos.rest;
            config.blockchain.endpoints.grpc_endpoint = endpoints.cosmos.grpc;
            config.blockchain.endpoints.cosmos_explorer = endpoints.explorer;
        }

        // Configure sender options
        if (features.cosmos.enabled) {
            config.blockchain.sender.option = {
                hdPaths: [stringToPath("m/44'/118'/0'/0/0")], // Standard Cosmos path
                prefix: process.env.COSMOS_PREFIX || 'cosmos'
            };
        } else if (features.evm.enabled) {
            config.blockchain.sender.option = {
                hdPaths: [stringToPath("m/44'/60'/0'/0/0")], // Ethereum path
                prefix: null
            };
        }

        // Configure fees
        if (features.evm.enabled) {
            config.blockchain.tx.fee.evm = {
                gasLimit: process.env.EVM_GAS_LIMIT || '100000',
                gasPrice: process.env.EVM_GAS_PRICE || '20000000000' // 20 gwei
            };
        }

        if (features.cosmos.enabled) {
            config.blockchain.tx.fee.cosmos = {
                amount: [{
                    amount: process.env.COSMOS_FEE_AMOUNT || '5000',
                    denom: process.env.COSMOS_FEE_DENOM || 'uatom'
                }],
                gas: process.env.COSMOS_GAS || '200000'
            };
        }

        // Configure rate limiting
        if (features.rateLimiting.enabled) {
            config.blockchain.limit = {
                address: features.rateLimiting.perAddress ?
                    (parseInt(process.env.LIMIT_PER_ADDRESS) || 1) : null,
                ip: features.rateLimiting.perIP ?
                    (parseInt(process.env.LIMIT_PER_IP) || 10) : null,
                window: parseInt(process.env.LIMIT_WINDOW) || 86400000, // 24 hours in ms
                ...features.rateLimiting.customLimits
            };
        }

        return config;
    }

    /**
     * Load token configuration from tokens.json
     */
    async loadTokenConfiguration() {
        const tokensPath = path.join(dirname(dirname(__dirname)), 'tokens.json');

        if (!fs.existsSync(tokensPath)) {
            console.warn('tokens.json not found, creating default configuration');
            await this.createDefaultTokenConfig(tokensPath);
        }

        const networkConfig = {
            name: this.config.blockchain.name,
            chainId: this.config.blockchain.ids.chainId,
            cosmosChainId: this.config.blockchain.ids.cosmosChainId,
            type: this.config.blockchain.type
        };

        this.tokenLoader = new TokenConfigLoader(networkConfig);

        // Load tokens based on enabled features
        if (this.featureConfig.isEnabled('evm')) {
            this.config.blockchain.tx.amounts = this.tokenLoader.getAllTokensForConfig();
            const faucetConfig = this.tokenLoader.getFaucetConfig();
            if (faucetConfig?.atomicMultiSend) {
                this.config.blockchain.contracts.atomicMultiSend = faucetConfig.atomicMultiSend;
            }
        }

        if (this.featureConfig.isEnabled('cosmos')) {
            // Add Cosmos native tokens to amounts
            const cosmosTokens = this.featureConfig.tokens.cosmos || [];
            cosmosTokens.forEach(token => {
                this.config.blockchain.tx.amounts.push({
                    denom: token.denom,
                    amount: token.amount,
                    type: 'cosmos-native'
                });
            });
        }
    }

    /**
     * Create default token configuration file
     */
    async createDefaultTokenConfig(tokensPath) {
        const defaultConfig = {
            networks: {
                [this.config.blockchain.name]: {
                    chainId: this.config.blockchain.ids.chainId,
                    faucetConfig: {
                        atomicMultiSend: null
                    },
                    tokens: []
                }
            },
            deploymentInfo: {
                lastUpdated: new Date().toISOString(),
                version: "1.0.0"
            }
        };

        fs.writeFileSync(tokensPath, JSON.stringify(defaultConfig, null, 2));
    }

    /**
     * Attach key management functions to config
     */
    attachKeyManagement() {
        const addresses = this.secureKeyManager.getAddresses();
        this.config.derivedAddresses = addresses;

        // Export key management functions
        this.config.getPrivateKey = () => this.secureKeyManager.getPrivateKeyHex();
        this.config.getPrivateKeyBytes = () => this.secureKeyManager.getPrivateKeyBytes();
        this.config.getPublicKeyBytes = () => this.secureKeyManager.getPublicKeyBytes();
        this.config.getEvmAddress = () => this.secureKeyManager.getEvmAddress();
        this.config.getCosmosAddress = () => this.secureKeyManager.getCosmosAddress();
        this.config.getEvmPublicKey = () => this.secureKeyManager.getEvmPublicKey();
        this.config.validateDerivedAddresses = (expected) =>
            this.secureKeyManager.validateAddresses(expected);
    }

    /**
     * Check if key management is required
     */
    requiresKeys() {
        return this.featureConfig.isEnabled('evm') ||
               this.featureConfig.isEnabled('cosmos');
    }

    /**
     * Log enabled features for debugging
     */
    logEnabledFeatures() {
        console.log('\n=== Enabled Features ===');

        if (this.featureConfig.isEnabled('evm')) {
            console.log('✓ EVM Support');
            if (this.featureConfig.isEnabled('evm.deployContracts')) {
                console.log('  - Contract Deployment');
            }
            if (this.featureConfig.isEnabled('evm.atomicMultiSend')) {
                console.log('  - Atomic Multi-Send');
            }
        }

        if (this.featureConfig.isEnabled('cosmos')) {
            console.log('✓ Cosmos Support');
            if (this.featureConfig.isEnabled('cosmos.nativeTokens')) {
                console.log('  - Native Token Distribution');
            }
            if (this.featureConfig.isEnabled('cosmos.ibcTransfers')) {
                console.log('  - IBC Transfers');
            }
        }

        if (this.featureConfig.isEnabled('walletConnect')) {
            console.log('✓ Wallet Connection');
            if (this.featureConfig.isEnabled('walletConnect.metamask')) {
                console.log('  - MetaMask');
            }
            if (this.featureConfig.isEnabled('walletConnect.keplr')) {
                console.log('  - Keplr');
            }
        }

        if (this.featureConfig.isEnabled('rateLimiting')) {
            console.log('✓ Rate Limiting');
            if (this.featureConfig.isEnabled('rateLimiting.perAddress')) {
                console.log('  - Per Address');
            }
            if (this.featureConfig.isEnabled('rateLimiting.perIP')) {
                console.log('  - Per IP');
            }
        }

        console.log('========================\n');
    }

    /**
     * Get the main configuration object
     */
    getConfig() {
        if (!this.initialized) {
            throw new Error('Configuration manager not initialized');
        }
        return this.config;
    }

    /**
     * Get feature configuration
     */
    getFeatureConfig() {
        return this.featureConfig;
    }

    /**
     * Check if a feature is enabled
     */
    isFeatureEnabled(featurePath) {
        return this.featureConfig?.isEnabled(featurePath) || false;
    }

    /**
     * Update configuration at runtime
     */
    async updateConfig(updates) {
        Object.assign(this.config, updates);

        // Reload token configuration if needed
        if (updates.blockchain?.tx?.amounts) {
            await this.loadTokenConfiguration();
        }
    }

    /**
     * Export configuration for frontend
     */
    exportForFrontend() {
        const safeConfig = {
            project: this.config.project,
            blockchain: {
                name: this.config.blockchain.name,
                type: this.config.blockchain.type,
                ids: this.config.blockchain.ids,
                endpoints: {
                    ...this.config.blockchain.endpoints,
                    // Remove sensitive endpoints
                    grpc_endpoint: undefined
                },
                tx: {
                    amounts: this.config.blockchain.tx.amounts.map(token => ({
                        ...token,
                        // Remove sensitive data
                        privateKey: undefined,
                        mnemonic: undefined
                    }))
                }
            },
            features: {
                evm: this.featureConfig.features.evm.enabled,
                cosmos: this.featureConfig.features.cosmos.enabled,
                walletConnect: this.featureConfig.features.walletConnect,
                ui: this.featureConfig.features.ui
            }
        };

        return safeConfig;
    }
}

// Singleton instance
const configManager = new ConfigManager();

export default configManager;