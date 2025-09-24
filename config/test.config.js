/**
 * Test Configuration for Local Network
 * Used for running tests against a local Hardhat/Anvil network
 */

export default {
  // Application settings
  app: {
    name: 'Faucet Test',
    version: '2.0.0',
    port: 8089, // Different port for test server
    environment: 'test',
    corsOrigins: ['*'],
  },

  // Local test network
  network: {
    name: 'localhost',
    chainId: 31337, // Default Hardhat/Anvil chain ID
    cosmosChainId: 'test-1',

    // Local network endpoints
    endpoints: {
      cosmos: {
        rpc: 'http://localhost:26657',
        lcd: 'http://localhost:1317',
      },
      evm: {
        rpc: 'http://localhost:8545', // Default Hardhat/Anvil RPC
        explorer: '', // No explorer for local
      }
    },

    features: {
      cosmos: false, // Disable Cosmos for simple testing
      evm: true,
      ibc: false,
    }
  },

  // Gas configuration for local network
  gas: {
    cosmos: {
      price: '0.025',
      denom: 'uatom',
      limit: 200000,
    },
    evm: {
      price: '1000000000', // 1 gwei for local
      limit: 500000,
      maxPriorityFee: '1000000000',
    }
  },

  // Test faucet settings
  faucet: {
    contracts: {
      atomicMultiSend: null, // Will be set during test deployment
    },

    // Disable rate limiting for tests
    rateLimit: {
      enabled: false,
      perAddressLimit: 0,
      perIpLimit: 0,
      windowMs: 0,
      database: {
        path: './.faucet/test-history.db',
        cleanupInterval: 86400000,
        retentionDays: 1,
      }
    },

    distribution: {
      cosmos: {
        native: {
          denom: 'uatom',
          amount: '1000000',
          displayName: 'ATOM',
        }
      }
    }
  },

  // Test token definitions with smaller amounts
  tokens: [
    {
      symbol: 'WBTC',
      name: 'Wrapped Bitcoin',
      decimals: 8,
      logoUri: '',
      description: 'Test WBTC',
      category: 'cryptocurrency',

      contract: {
        address: null,
        implementation: 'src/tokens/WBTC.sol',
      },

      faucet: {
        enabled: true,
        amountPerRequest: '10000000', // 0.1 WBTC for tests
        targetBalance: '10000000000', // 100 WBTC
        mintOnDeploy: '10000000000', // Mint 100 WBTC on deployment
      },

      features: {
        mintable: true,
        burnable: true,
        pausable: false,
      }
    },
    {
      symbol: 'PEPE',
      name: 'Pepe Token',
      decimals: 18,
      logoUri: '',
      description: 'Test PEPE',
      category: 'meme',

      contract: {
        address: null,
        implementation: 'src/tokens/PEPE.sol',
      },

      faucet: {
        enabled: true,
        amountPerRequest: '100000000000000000000', // 100 PEPE for tests
        targetBalance: '100000000000000000000000', // 100,000 PEPE
        mintOnDeploy: '100000000000000000000000', // Mint 100k PEPE on deployment
      },

      features: {
        mintable: true,
        burnable: true,
        pausable: false,
      }
    },
    {
      symbol: 'USDT',
      name: 'Tether USD',
      decimals: 6,
      logoUri: '',
      description: 'Test USDT',
      category: 'stablecoin',

      contract: {
        address: null,
        implementation: 'src/tokens/USDT.sol',
      },

      faucet: {
        enabled: true,
        amountPerRequest: '100000000', // 100 USDT for tests
        targetBalance: '100000000000', // 100,000 USDT
        mintOnDeploy: '100000000000', // Mint 100k USDT on deployment
      },

      features: {
        mintable: true,
        burnable: false,
        pausable: false,
      }
    }
  ],

  // Test logging
  logging: {
    level: 'debug',
    format: 'simple',
    rotateFiles: false,
    maxSize: '20m',
    maxFiles: '1d',
    directory: './.faucet/test-logs',
  },

  // Test security settings
  security: {
    keyDerivationPath: "m/44'/60'/0'/0/0",
    addressCachePath: './.faucet/test-cached-addresses.json',

    cors: {
      credentials: true,
      methods: ['GET', 'POST'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    }
  },

  // Test deployment settings
  deployment: {
    artifactsDir: './deployments/test',
    forgeConfig: './foundry.toml',
    autoMintTokens: true,
    verifyContracts: false,
  },

  // Test frontend settings
  frontend: {
    buildDir: './dist',
    publicPath: '/',
    api: {
      baseUrl: 'http://localhost:8089',
    }
  }
};