#!/usr/bin/env node

/**
 * Configuration validation script
 * Validates environment configuration before deployment
 */

import 'dotenv/config';
import { JsonRpcProvider } from 'ethers';
import ConfigManager from '../src/ConfigManager.js';
import FeatureConfig from '../src/FeatureConfig.js';

const colors = {
    reset: '\x1b[0m',
    green: '\x1b[32m',
    red: '\x1b[31m',
    yellow: '\x1b[33m',
    blue: '\x1b[34m',
    cyan: '\x1b[36m'
};

class ConfigValidator {
    constructor() {
        this.errors = [];
        this.warnings = [];
        this.info = [];
    }

    log(message, type = 'info') {
        const prefix = {
            error: `${colors.red}✗${colors.reset}`,
            warning: `${colors.yellow}⚠${colors.reset}`,
            success: `${colors.green}✓${colors.reset}`,
            info: `${colors.blue}ℹ${colors.reset}`
        };

        console.log(`${prefix[type] || prefix.info} ${message}`);

        if (type === 'error') this.errors.push(message);
        if (type === 'warning') this.warnings.push(message);
        if (type === 'info') this.info.push(message);
    }

    async validate() {
        console.log(`\n${colors.cyan}=== Configuration Validator ===${colors.reset}\n`);

        // 1. Check environment variables
        await this.validateEnvironment();

        // 2. Load and validate configuration
        await this.validateConfiguration();

        // 3. Test network connectivity
        await this.testConnectivity();

        // 4. Validate features consistency
        await this.validateFeatures();

        // 5. Check dependencies
        await this.checkDependencies();

        // Print summary
        this.printSummary();

        return this.errors.length === 0;
    }

    async validateEnvironment() {
        console.log(`\n${colors.blue}Checking environment variables...${colors.reset}`);

        // Check for mnemonic
        if (!process.env.MNEMONIC) {
            this.log('MNEMONIC not set in environment', 'error');
        } else {
            const words = process.env.MNEMONIC.split(' ').length;
            if (words !== 12 && words !== 24) {
                this.log(`Invalid mnemonic length: ${words} words (expected 12 or 24)`, 'error');
            } else {
                this.log('Valid mnemonic found', 'success');
            }
        }

        // Check network configuration
        const networkType = process.env.NETWORK_TYPE || 'evm';
        this.log(`Network type: ${networkType}`, 'info');

        if (networkType === 'evm' || networkType === 'dual') {
            if (!process.env.EVM_RPC_URL && !process.env.RPC_URL) {
                this.log('EVM RPC URL not configured', 'error');
            } else {
                this.log('EVM RPC URL configured', 'success');
            }

            if (!process.env.CHAIN_ID) {
                this.log('EVM Chain ID not configured', 'warning');
            }
        }

        if (networkType === 'cosmos' || networkType === 'dual') {
            if (!process.env.COSMOS_RPC_URL) {
                this.log('Cosmos RPC URL not configured', 'error');
            } else {
                this.log('Cosmos RPC URL configured', 'success');
            }

            if (!process.env.COSMOS_CHAIN_ID) {
                this.log('Cosmos Chain ID not configured', 'error');
            }
        }
    }

    async validateConfiguration() {
        console.log(`\n${colors.blue}Loading configuration...${colors.reset}`);

        try {
            // Try to load configuration
            const preset = process.env.CONFIG_PRESET;
            const options = preset ? { preset } : {};

            await ConfigManager.initialize(options);
            const config = ConfigManager.getConfig();
            const featureConfig = ConfigManager.getFeatureConfig();

            this.log('Configuration loaded successfully', 'success');

            // Validate configuration structure
            if (!config.blockchain) {
                this.log('Invalid configuration: missing blockchain section', 'error');
            }

            if (!config.features) {
                this.log('Invalid configuration: missing features section', 'error');
            }

            // Log enabled features
            const enabledFeatures = [];
            if (featureConfig.isEnabled('evm')) enabledFeatures.push('EVM');
            if (featureConfig.isEnabled('cosmos')) enabledFeatures.push('Cosmos');
            if (featureConfig.isEnabled('rateLimiting')) enabledFeatures.push('Rate Limiting');
            if (featureConfig.isEnabled('walletConnect')) enabledFeatures.push('Wallet Connect');

            this.log(`Enabled features: ${enabledFeatures.join(', ')}`, 'info');

        } catch (error) {
            this.log(`Failed to load configuration: ${error.message}`, 'error');
        }
    }

    async testConnectivity() {
        console.log(`\n${colors.blue}Testing network connectivity...${colors.reset}`);

        const config = ConfigManager.getConfig();
        const featureConfig = ConfigManager.getFeatureConfig();

        // Test EVM connectivity
        if (featureConfig.isEnabled('evm')) {
            const evmEndpoint = config.blockchain.endpoints.evm_endpoint;
            if (evmEndpoint) {
                try {
                    const provider = new JsonRpcProvider(evmEndpoint);
                    const [chainId, blockNumber] = await Promise.all([
                        provider.getNetwork().then(n => Number(n.chainId)),
                        provider.getBlockNumber()
                    ]);

                    this.log(`EVM connection successful (Chain ID: ${chainId}, Block: ${blockNumber})`, 'success');

                    // Check if chain ID matches configuration
                    if (config.blockchain.ids.chainId && config.blockchain.ids.chainId !== chainId) {
                        this.log(`Chain ID mismatch: configured ${config.blockchain.ids.chainId}, actual ${chainId}`, 'warning');
                    }

                } catch (error) {
                    this.log(`EVM connection failed: ${error.message}`, 'error');
                }
            }
        }

        // Test Cosmos connectivity
        if (featureConfig.isEnabled('cosmos')) {
            const cosmosEndpoint = config.blockchain.endpoints.rpc_endpoint;
            if (cosmosEndpoint) {
                try {
                    const response = await fetch(`${cosmosEndpoint}/status`);
                    if (response.ok) {
                        const data = await response.json();
                        const chainId = data.result?.node_info?.network;
                        const height = data.result?.sync_info?.latest_block_height;

                        this.log(`Cosmos connection successful (Chain: ${chainId}, Height: ${height})`, 'success');

                        // Check if chain ID matches
                        if (config.blockchain.ids.cosmosChainId && config.blockchain.ids.cosmosChainId !== chainId) {
                            this.log(`Cosmos chain ID mismatch: configured ${config.blockchain.ids.cosmosChainId}, actual ${chainId}`, 'warning');
                        }
                    } else {
                        this.log(`Cosmos connection failed: HTTP ${response.status}`, 'error');
                    }
                } catch (error) {
                    this.log(`Cosmos connection failed: ${error.message}`, 'error');
                }
            }
        }
    }

    async validateFeatures() {
        console.log(`\n${colors.blue}Validating feature consistency...${colors.reset}`);

        const config = ConfigManager.getConfig();
        const featureConfig = ConfigManager.getFeatureConfig();

        // Check EVM features consistency
        if (featureConfig.isEnabled('evm')) {
            if (featureConfig.isEnabled('evm.deployContracts')) {
                // Check if we have Solidity contracts
                const fs = await import('fs');
                const contractsExist = fs.existsSync('./src/AtomicMultiSend.sol');
                if (!contractsExist) {
                    this.log('Contract deployment enabled but contracts not found', 'warning');
                }
            }

            if (featureConfig.isEnabled('evm.atomicMultiSend')) {
                if (!config.blockchain.contracts?.atomicMultiSend && !featureConfig.isEnabled('evm.deployContracts')) {
                    this.log('AtomicMultiSend enabled but no contract address configured', 'warning');
                }
            }
        }

        // Check rate limiting consistency
        if (featureConfig.isEnabled('rateLimiting')) {
            if (!featureConfig.isEnabled('rateLimiting.perAddress') && !featureConfig.isEnabled('rateLimiting.perIP')) {
                this.log('Rate limiting enabled but no limiting method selected', 'warning');
            }

            if (!config.db?.path) {
                this.log('Rate limiting enabled but database path not configured', 'warning');
            }
        }

        // Check wallet connect consistency
        if (featureConfig.isEnabled('walletConnect')) {
            if (!process.env.VITE_REOWN_PROJECT_ID && featureConfig.isEnabled('walletConnect.walletConnectV2')) {
                this.log('WalletConnect V2 enabled but project ID not configured', 'warning');
            }
        }
    }

    async checkDependencies() {
        console.log(`\n${colors.blue}Checking dependencies...${colors.reset}`);

        const requiredDeps = [];
        const featureConfig = ConfigManager.getFeatureConfig();

        // Check required dependencies based on features
        if (featureConfig.isEnabled('evm')) {
            requiredDeps.push('ethers');
        }

        if (featureConfig.isEnabled('cosmos')) {
            requiredDeps.push('@cosmjs/stargate', '@cosmjs/proto-signing');
        }

        if (featureConfig.isEnabled('rateLimiting')) {
            requiredDeps.push('better-sqlite3');
        }

        // Verify dependencies are installed
        for (const dep of requiredDeps) {
            try {
                await import(dep);
                this.log(`Dependency '${dep}' found`, 'success');
            } catch (error) {
                this.log(`Required dependency '${dep}' not installed`, 'error');
            }
        }
    }

    printSummary() {
        console.log(`\n${colors.cyan}=== Validation Summary ===${colors.reset}\n`);

        if (this.errors.length === 0) {
            console.log(`${colors.green}✓ Configuration is valid!${colors.reset}`);
        } else {
            console.log(`${colors.red}✗ Configuration has errors:${colors.reset}`);
            this.errors.forEach(error => {
                console.log(`  ${colors.red}•${colors.reset} ${error}`);
            });
        }

        if (this.warnings.length > 0) {
            console.log(`\n${colors.yellow}⚠ Warnings:${colors.reset}`);
            this.warnings.forEach(warning => {
                console.log(`  ${colors.yellow}•${colors.reset} ${warning}`);
            });
        }

        console.log('\n' + '='.repeat(40) + '\n');

        // Exit with appropriate code
        if (this.errors.length > 0) {
            console.log(`${colors.red}Please fix the errors before deployment.${colors.reset}`);
            process.exit(1);
        } else if (this.warnings.length > 0) {
            console.log(`${colors.yellow}Deployment can proceed, but review warnings.${colors.reset}`);
        } else {
            console.log(`${colors.green}Ready for deployment!${colors.reset}`);
        }
    }
}

// Run validator
const validator = new ConfigValidator();
validator.validate().catch(error => {
    console.error(`${colors.red}Validation failed:${colors.reset}`, error);
    process.exit(1);
});