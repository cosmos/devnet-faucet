/**
 * Feature configuration system for multi-chain deployment flexibility
 * Allows toggling of features based on deployment environment
 */

class FeatureConfig {
    constructor(config = {}) {
        // Default feature flags - all disabled by default for safety
        this.features = {
            // Core EVM features
            evm: {
                enabled: config.evm?.enabled ?? true,
                deployContracts: config.evm?.deployContracts ?? false,
                distributeTokens: config.evm?.distributeTokens ?? true,
                atomicMultiSend: config.evm?.atomicMultiSend ?? true,
            },

            // Cosmos chain features
            cosmos: {
                enabled: config.cosmos?.enabled ?? false,
                nativeTokens: config.cosmos?.nativeTokens ?? false,
                ibcTransfers: config.cosmos?.ibcTransfers ?? false,
            },

            // Wallet connection features
            walletConnect: {
                enabled: config.walletConnect?.enabled ?? false,
                walletConnectV2: config.walletConnect?.walletConnectV2 ?? false,
                metamask: config.walletConnect?.metamask ?? false,
                keplr: config.walletConnect?.keplr ?? false,
            },

            // Rate limiting and security
            rateLimiting: {
                enabled: config.rateLimiting?.enabled ?? true,
                perAddress: config.rateLimiting?.perAddress ?? true,
                perIP: config.rateLimiting?.perIP ?? true,
                customLimits: config.rateLimiting?.customLimits ?? {},
            },

            // Monitoring and logging
            monitoring: {
                enabled: config.monitoring?.enabled ?? true,
                logRotation: config.monitoring?.logRotation ?? true,
                metrics: config.monitoring?.metrics ?? false,
                healthCheck: config.monitoring?.healthCheck ?? true,
            },

            // UI features
            ui: {
                enabled: config.ui?.enabled ?? true,
                explorer: config.ui?.explorer ?? true,
                transactionHistory: config.ui?.transactionHistory ?? false,
                networkSelector: config.ui?.networkSelector ?? false,
            },
        };

        // Network-specific configuration
        this.network = {
            name: config.network?.name || 'evm-devnet',
            type: config.network?.type || 'evm', // 'evm', 'cosmos', or 'dual'
            chainId: config.network?.chainId || 31337,
            cosmosChainId: config.network?.cosmosChainId || null,
            isTestnet: config.network?.isTestnet ?? true,
            resetFrequency: config.network?.resetFrequency || 'daily', // 'hourly', 'daily', 'weekly', 'never'
        };

        // Endpoints configuration
        this.endpoints = {
            rpc: config.endpoints?.rpc || null,
            websocket: config.endpoints?.websocket || null,
            cosmos: {
                rpc: config.endpoints?.cosmos?.rpc || null,
                rest: config.endpoints?.cosmos?.rest || null,
                grpc: config.endpoints?.cosmos?.grpc || null,
            },
            explorer: config.endpoints?.explorer || null,
        };

        // Token configuration
        this.tokens = {
            native: config.tokens?.native || {
                symbol: 'ETH',
                decimals: 18,
                amount: '0.1',
            },
            erc20: config.tokens?.erc20 || [],
            cosmos: config.tokens?.cosmos || [],
        };

        // Validate configuration
        this.validate();
    }

    /**
     * Validate configuration consistency
     */
    validate() {
        // Check for required endpoints when features are enabled
        if (this.features.evm.enabled && !this.endpoints.rpc) {
            throw new Error('EVM RPC endpoint required when EVM features are enabled');
        }

        if (this.features.cosmos.enabled) {
            if (!this.endpoints.cosmos.rpc) {
                throw new Error('Cosmos RPC endpoint required when Cosmos features are enabled');
            }
            if (!this.network.cosmosChainId) {
                throw new Error('Cosmos chain ID required when Cosmos features are enabled');
            }
        }

        // Check network type consistency
        if (this.network.type === 'dual' && (!this.features.evm.enabled || !this.features.cosmos.enabled)) {
            console.warn('Network type is "dual" but not all features are enabled');
        }

        // Validate rate limiting configuration
        if (this.features.rateLimiting.enabled) {
            if (!this.features.rateLimiting.perAddress && !this.features.rateLimiting.perIP) {
                console.warn('Rate limiting enabled but no limiting method selected');
            }
        }

        return true;
    }

    /**
     * Check if a feature is enabled
     */
    isEnabled(featurePath) {
        const keys = featurePath.split('.');
        let current = this.features;

        for (const key of keys) {
            if (current[key] === undefined) {
                return false;
            }
            current = current[key];
        }

        return current === true || current?.enabled === true;
    }

    /**
     * Update feature configuration
     */
    setFeature(featurePath, value) {
        const keys = featurePath.split('.');
        let current = this.features;

        for (let i = 0; i < keys.length - 1; i++) {
            if (!current[keys[i]]) {
                current[keys[i]] = {};
            }
            current = current[keys[i]];
        }

        current[keys[keys.length - 1]] = value;
        this.validate();
    }

    /**
     * Get configuration for a specific feature
     */
    getFeatureConfig(feature) {
        return this.features[feature] || {};
    }

    /**
     * Export configuration as JSON
     */
    toJSON() {
        return {
            features: this.features,
            network: this.network,
            endpoints: this.endpoints,
            tokens: this.tokens,
        };
    }

    /**
     * Create configuration from environment variables
     */
    static fromEnv() {
        return new FeatureConfig({
            evm: {
                enabled: process.env.ENABLE_EVM !== 'false',
                deployContracts: process.env.DEPLOY_CONTRACTS === 'true',
                distributeTokens: process.env.DISTRIBUTE_TOKENS !== 'false',
                atomicMultiSend: process.env.ATOMIC_MULTISEND !== 'false',
            },
            cosmos: {
                enabled: process.env.ENABLE_COSMOS === 'true',
                nativeTokens: process.env.COSMOS_NATIVE_TOKENS === 'true',
                ibcTransfers: process.env.COSMOS_IBC === 'true',
            },
            walletConnect: {
                enabled: process.env.ENABLE_WALLET_CONNECT === 'true',
                walletConnectV2: process.env.WALLET_CONNECT_V2 === 'true',
                metamask: process.env.ENABLE_METAMASK === 'true',
                keplr: process.env.ENABLE_KEPLR === 'true',
            },
            rateLimiting: {
                enabled: process.env.ENABLE_RATE_LIMITING !== 'false',
                perAddress: process.env.RATE_LIMIT_ADDRESS !== 'false',
                perIP: process.env.RATE_LIMIT_IP !== 'false',
                customLimits: process.env.RATE_LIMIT_CUSTOM ? JSON.parse(process.env.RATE_LIMIT_CUSTOM) : {},
            },
            monitoring: {
                enabled: process.env.ENABLE_MONITORING !== 'false',
                logRotation: process.env.LOG_ROTATION !== 'false',
                metrics: process.env.ENABLE_METRICS === 'true',
                healthCheck: process.env.ENABLE_HEALTH_CHECK !== 'false',
            },
            ui: {
                enabled: process.env.ENABLE_UI !== 'false',
                explorer: process.env.ENABLE_EXPLORER !== 'false',
                transactionHistory: process.env.ENABLE_TX_HISTORY === 'true',
                networkSelector: process.env.ENABLE_NETWORK_SELECTOR === 'true',
            },
            network: {
                name: process.env.NETWORK_NAME || 'evm-devnet',
                type: process.env.NETWORK_TYPE || 'evm',
                chainId: parseInt(process.env.CHAIN_ID || '31337'),
                cosmosChainId: process.env.COSMOS_CHAIN_ID || null,
                isTestnet: process.env.IS_TESTNET !== 'false',
                resetFrequency: process.env.RESET_FREQUENCY || 'daily',
            },
            endpoints: {
                rpc: process.env.RPC_URL || process.env.EVM_RPC_URL,
                websocket: process.env.WS_URL || process.env.EVM_WS_URL,
                cosmos: {
                    rpc: process.env.COSMOS_RPC_URL,
                    rest: process.env.COSMOS_REST_URL,
                    grpc: process.env.COSMOS_GRPC_URL,
                },
                explorer: process.env.EXPLORER_URL,
            },
            tokens: {
                native: {
                    symbol: process.env.NATIVE_TOKEN_SYMBOL || 'ETH',
                    decimals: parseInt(process.env.NATIVE_TOKEN_DECIMALS || '18'),
                    amount: process.env.NATIVE_TOKEN_AMOUNT || '0.1',
                },
                erc20: process.env.ERC20_TOKENS ? JSON.parse(process.env.ERC20_TOKENS) : [],
                cosmos: process.env.COSMOS_TOKENS ? JSON.parse(process.env.COSMOS_TOKENS) : [],
            },
        });
    }

    /**
     * Preset configurations for common scenarios
     */
    static presets = {
        // Pure EVM chain (like local Hardhat/Ganache)
        evmOnly: {
            evm: { enabled: true, deployContracts: true, distributeTokens: true, atomicMultiSend: true },
            cosmos: { enabled: false },
            walletConnect: { enabled: true, metamask: true },
            rateLimiting: { enabled: true, perAddress: true, perIP: true },
            network: { type: 'evm' },
        },

        // Cosmos chain with EVM module
        cosmosWithEvm: {
            evm: { enabled: true, deployContracts: false, distributeTokens: true, atomicMultiSend: true },
            cosmos: { enabled: true, nativeTokens: true, ibcTransfers: false },
            walletConnect: { enabled: true, metamask: true, keplr: true },
            rateLimiting: { enabled: true, perAddress: true, perIP: true },
            network: { type: 'dual' },
        },

        // Pure Cosmos chain
        cosmosOnly: {
            evm: { enabled: false },
            cosmos: { enabled: true, nativeTokens: true, ibcTransfers: true },
            walletConnect: { enabled: true, keplr: true },
            rateLimiting: { enabled: true, perAddress: true, perIP: false },
            network: { type: 'cosmos' },
        },

        // Development mode (all features for testing)
        development: {
            evm: { enabled: true, deployContracts: true, distributeTokens: true, atomicMultiSend: true },
            cosmos: { enabled: true, nativeTokens: true, ibcTransfers: true },
            walletConnect: { enabled: true, walletConnectV2: true, metamask: true, keplr: true },
            rateLimiting: { enabled: false },
            monitoring: { enabled: true, metrics: true },
            ui: { enabled: true, explorer: true, transactionHistory: true, networkSelector: true },
            network: { type: 'dual', isTestnet: true },
        },

        // Production mode (conservative settings)
        production: {
            evm: { enabled: true, deployContracts: false, distributeTokens: true, atomicMultiSend: true },
            cosmos: { enabled: false },
            walletConnect: { enabled: false },
            rateLimiting: { enabled: true, perAddress: true, perIP: true },
            monitoring: { enabled: true, logRotation: true, metrics: true, healthCheck: true },
            ui: { enabled: true, explorer: true },
            network: { type: 'evm', isTestnet: false },
        },
    };

    /**
     * Load preset configuration
     */
    static loadPreset(presetName, overrides = {}) {
        const preset = FeatureConfig.presets[presetName];
        if (!preset) {
            throw new Error(`Unknown preset: ${presetName}`);
        }

        // Deep merge preset with overrides
        const config = JSON.parse(JSON.stringify(preset)); // Deep clone
        Object.assign(config, overrides);

        return new FeatureConfig(config);
    }
}

export default FeatureConfig;