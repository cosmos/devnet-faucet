/**
 * Simplified Configuration Manager
 * Loads and manages the unified configuration
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';
import appConfig from '../config/app.config.js';
import logger, { logProcessStart, logProcessComplete, logProcessError, logConfigChange } from './utils/logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

class ConfigManager {
  constructor() {
    this.config = null;
    this.initialized = false;
  }

  /**
   * Initialize configuration
   */
  async initialize() {
    try {
      logProcessStart('ConfigManager.initialize');

      // Load base configuration
      this.config = JSON.parse(JSON.stringify(appConfig)); // Deep clone

      // Load deployed contract addresses if they exist
      await this.loadDeployedAddresses();

      // Validate configuration
      this.validateConfiguration();

      this.initialized = true;

      logProcessComplete('ConfigManager.initialize', {
        network: this.config.network.name,
        chainId: this.config.network.chainId,
        tokenCount: this.config.tokens.length
      });

      return this.config;
    } catch (error) {
      logProcessError('ConfigManager.initialize', error);
      throw error;
    }
  }

  /**
   * Load deployed contract addresses from deployment artifacts
   */
  async loadDeployedAddresses() {
    try {
      const deploymentFile = path.join(__dirname, '..', 'deployments', 'latest-deployment.json');

      if (!fs.existsSync(deploymentFile)) {
        logger.info('No deployment artifacts found, using default configuration');
        return;
      }

      const deployment = JSON.parse(fs.readFileSync(deploymentFile, 'utf8'));

      // Update AtomicMultiSend address
      if (deployment.atomicMultiSend) {
        const oldAddress = this.config.faucet.contracts.atomicMultiSend;
        this.config.faucet.contracts.atomicMultiSend = deployment.atomicMultiSend;
        logConfigChange('faucet.contracts.atomicMultiSend', oldAddress, deployment.atomicMultiSend);
      }

      // Update token contract addresses
      if (deployment.tokens) {
        for (const deployedToken of deployment.tokens) {
          const token = this.config.tokens.find(t => t.symbol === deployedToken.symbol);
          if (token) {
            const oldAddress = token.contract.address;
            token.contract.address = deployedToken.address;
            logConfigChange(`tokens.${token.symbol}.address`, oldAddress, deployedToken.address);
          }
        }
      }

      logger.info('Loaded deployed contract addresses', {
        atomicMultiSend: deployment.atomicMultiSend,
        tokens: deployment.tokens?.map(t => `${t.symbol}: ${t.address}`)
      });

    } catch (error) {
      logger.warn('Could not load deployment artifacts', { error: error.message });
    }
  }

  /**
   * Validate configuration
   */
  validateConfiguration() {
    const errors = [];

    // Check required network settings
    if (!this.config.network.chainId) {
      errors.push('Network chainId is required');
    }

    if (!this.config.network.endpoints.evm.rpc) {
      errors.push('EVM RPC endpoint is required');
    }

    if (this.config.network.features.cosmos && !this.config.network.endpoints.cosmos.rpc) {
      errors.push('Cosmos RPC endpoint is required when Cosmos is enabled');
    }

    // Check token configuration
    for (const token of this.config.tokens) {
      if (!token.symbol || !token.decimals) {
        errors.push(`Invalid token configuration: ${token.symbol || 'unknown'}`);
      }
      if (token.faucet.enabled && !token.faucet.amountPerRequest) {
        errors.push(`Token ${token.symbol} is enabled but has no distribution amount`);
      }
    }

    // Check rate limiting database path
    if (this.config.faucet.rateLimit.enabled) {
      const dbDir = path.dirname(this.config.faucet.rateLimit.database.path);
      if (!fs.existsSync(dbDir)) {
        fs.mkdirSync(dbDir, { recursive: true });
        logger.info(`Created rate limiting database directory: ${dbDir}`);
      }
    }

    if (errors.length > 0) {
      throw new Error(`Configuration validation failed:\n${errors.join('\n')}`);
    }

    logger.debug('Configuration validated successfully');
  }

  /**
   * Update configuration at runtime
   */
  updateConfig(updates) {
    try {
      logProcessStart('ConfigManager.updateConfig', { updates });

      // Deep merge updates
      this.config = this.deepMerge(this.config, updates);

      // Revalidate
      this.validateConfiguration();

      logProcessComplete('ConfigManager.updateConfig');
      return this.config;
    } catch (error) {
      logProcessError('ConfigManager.updateConfig', error);
      throw error;
    }
  }

  /**
   * Save deployed addresses back to configuration
   */
  async saveDeployedAddresses(deployment) {
    try {
      logProcessStart('ConfigManager.saveDeployedAddresses');

      const deploymentDir = path.join(__dirname, '..', 'deployments');
      if (!fs.existsSync(deploymentDir)) {
        fs.mkdirSync(deploymentDir, { recursive: true });
      }

      // Save with timestamp
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      const timestampFile = path.join(deploymentDir, `${timestamp}-deployment.json`);
      fs.writeFileSync(timestampFile, JSON.stringify(deployment, null, 2));

      // Save as latest
      const latestFile = path.join(deploymentDir, 'latest-deployment.json');
      fs.writeFileSync(latestFile, JSON.stringify(deployment, null, 2));

      // Update in-memory config
      await this.loadDeployedAddresses();

      logProcessComplete('ConfigManager.saveDeployedAddresses', {
        deployment: latestFile
      });

    } catch (error) {
      logProcessError('ConfigManager.saveDeployedAddresses', error);
      throw error;
    }
  }

  /**
   * Get specific configuration section
   */
  get(path) {
    if (!this.initialized) {
      throw new Error('ConfigManager not initialized');
    }

    const keys = path.split('.');
    let value = this.config;

    for (const key of keys) {
      if (value && typeof value === 'object' && key in value) {
        value = value[key];
      } else {
        return undefined;
      }
    }

    return value;
  }

  /**
   * Get token by symbol
   */
  getToken(symbol) {
    return this.config.tokens.find(t => t.symbol === symbol);
  }

  /**
   * Get enabled tokens
   */
  getEnabledTokens() {
    return this.config.tokens.filter(t => t.faucet.enabled);
  }

  /**
   * Check if feature is enabled
   */
  isFeatureEnabled(feature) {
    switch (feature) {
      case 'cosmos':
        return this.config.network.features.cosmos;
      case 'evm':
        return this.config.network.features.evm;
      case 'rateLimit':
        return this.config.faucet.rateLimit.enabled;
      default:
        return false;
    }
  }

  /**
   * Get full configuration
   */
  getConfig() {
    if (!this.initialized) {
      throw new Error('ConfigManager not initialized');
    }
    return this.config;
  }

  /**
   * Export configuration for frontend
   */
  exportForFrontend() {
    const safeConfig = {
      project: {
        name: this.config.app.name,
        version: this.config.app.version,
      },
      network: {
        name: this.config.network.name,
        chainId: this.config.network.chainId,
        cosmosChainId: this.config.network.cosmosChainId,
        endpoints: {
          evmRpc: this.config.network.endpoints.evm.rpc,
          evmExplorer: this.config.network.endpoints.evm.explorer,
          cosmosRpc: this.config.network.endpoints.cosmos?.rpc,
          cosmosLcd: this.config.network.endpoints.cosmos?.lcd,
        },
        features: this.config.network.features,
      },
      tokens: this.config.tokens.map(token => ({
        symbol: token.symbol,
        name: token.name,
        decimals: token.decimals,
        logoUri: token.logoUri,
        description: token.description,
        category: token.category,
        contract: {
          address: token.contract.address,
        },
        faucet: {
          enabled: token.faucet.enabled,
          amountPerRequest: token.faucet.amountPerRequest,
        }
      })),
      faucet: {
        contracts: {
          atomicMultiSend: this.config.faucet.contracts.atomicMultiSend,
        },
        rateLimit: {
          enabled: this.config.faucet.rateLimit.enabled,
          perAddressLimit: this.config.faucet.rateLimit.perAddressLimit,
          perIpLimit: this.config.faucet.rateLimit.perIpLimit,
          windowMs: this.config.faucet.rateLimit.windowMs,
        },
        distribution: this.config.faucet.distribution,
      }
    };

    return safeConfig;
  }

  /**
   * Deep merge helper
   */
  deepMerge(target, source) {
    const result = { ...target };

    for (const key in source) {
      if (source[key] && typeof source[key] === 'object' && !Array.isArray(source[key])) {
        result[key] = this.deepMerge(target[key] || {}, source[key]);
      } else {
        result[key] = source[key];
      }
    }

    return result;
  }
}

// Export singleton instance
const configManager = new ConfigManager();
export default configManager;