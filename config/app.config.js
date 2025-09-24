/**
 * Faucet configuration
 */

export default {
  // Application settings
  app: {
    name: 'Cosmos EVM Devnet Faucet',
    version: '2.0.0',
    port: process.env.PORT || 8088,
    environment: process.env.NODE_ENV || 'development',
    corsOrigins: process.env.CORS_ORIGINS?.split(',') || ['*'],
  },

  // Network configuration
  network: {
    name: 'cosmos-evm-devnet',
    chainId: 4231,  // EVM chain ID
    cosmosChainId: '4321',  // Cosmos chain ID

    // RPC endpoints
    endpoints: {
      cosmos: {
        rpc: process.env.COSMOS_RPC || 'https://devnet-1-rpc.ib.skip.build',
        lcd: process.env.COSMOS_LCD || 'https://devnet-1-lcd.ib.skip.build',
      },
      evm: {
        rpc: process.env.EVM_RPC || 'https://devnet-1-evmrpc.ib.skip.build',
        explorer: process.env.EVM_EXPLORER || 'https://evm-devnet-1.cloud.blockscout.com',
      }
    },

    // Network features
    features: {
      cosmos: true,
      evm: true,
      ibc: false,  // Future feature
    }
  },

  // Gas configuration
  gas: {
    cosmos: {
      price: '0.025',
      denom: 'uatom',
      limit: 200000,
    },
    evm: {
      price: '20000000000',  // 20 gwei
      limit: 500000,
      maxPriorityFee: '2000000000',  // 2 gwei
    }
  },

  // Faucet settings
  faucet: {
    // Deployed contract addresses (will be updated by deployment script)
    contracts: {
      atomicMultiSend: null,  // Will be set during deployment
    },

    // Rate limiting
    rateLimit: {
      enabled: process.env.NODE_ENV === 'production',
      perAddressLimit: 1,  // requests per window
      perIpLimit: 10,  // requests per window
      windowMs: 86400000,  // 24 hours in milliseconds
      database: {
        path: './.faucet/history.db',
        cleanupInterval: 86400000,  // Clean old records daily
        retentionDays: 30,  // Keep records for 30 days
      }
    },

    // Distribution amounts
    distribution: {
      cosmos: {
        native: {
          denom: 'uatom',
          amount: '1000000',  // 1 ATOM (6 decimals)
          displayName: 'ATOM',
        }
      }
    }
  },

  // Token definitions
  tokens: [
    {
      symbol: 'WBTC',
      name: 'Wrapped Bitcoin',
      decimals: 8,
      logoUri: 'https://assets.coingecko.com/coins/images/7598/small/wrapped_bitcoin_wbtc.png',
      description: 'Wrapped Bitcoin - pegged 1:1 with Bitcoin',
      category: 'cryptocurrency',

      // Contract info (will be updated by deployment)
      contract: {
        address: null,
        implementation: 'src/tokens/WBTC.sol',
      },

      // Faucet distribution
      faucet: {
        enabled: true,
        amountPerRequest: '100000000',  // 1 WBTC (8 decimals)
        targetBalance: '1000000000000',  // 10,000 WBTC
        mintOnDeploy: '1000000000000',  // Mint 10,000 WBTC on deployment
      },

      // Token features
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
      logoUri: 'https://assets.coingecko.com/coins/images/29850/small/pepe-token.jpeg',
      description: 'The most memeable memecoin',
      category: 'meme',

      contract: {
        address: null,
        implementation: 'src/tokens/PEPE.sol',
      },

      faucet: {
        enabled: true,
        amountPerRequest: '1000000000000000000000',  // 1,000 PEPE (18 decimals)
        targetBalance: '1000000000000000000000000',  // 1,000,000 PEPE
        mintOnDeploy: '1000000000000000000000000',  // Mint 1M PEPE on deployment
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
      logoUri: 'https://assets.coingecko.com/coins/images/325/small/Tether.png',
      description: 'Tether USD stablecoin',
      category: 'stablecoin',

      contract: {
        address: null,
        implementation: 'src/tokens/USDT.sol',
      },

      faucet: {
        enabled: true,
        amountPerRequest: '1000000000',  // 1,000 USDT (6 decimals)
        targetBalance: '1000000000000',  // 1,000,000 USDT
        mintOnDeploy: '1000000000000',  // Mint 1M USDT on deployment
      },

      features: {
        mintable: true,
        burnable: false,
        pausable: false,
      }
    }
  ],

  // Logging configuration
  logging: {
    level: process.env.LOG_LEVEL || (process.env.NODE_ENV === 'production' ? 'info' : 'debug'),
    format: process.env.NODE_ENV === 'production' ? 'json' : 'simple',
    rotateFiles: true,
    maxSize: '20m',
    maxFiles: '7d',
    directory: './.faucet/logs',
  },

  // Security settings
  security: {
    // Key management (mnemonic in env variable)
    keyDerivationPath: "m/44'/60'/0'/0/0",  // Ethereum compatible
    addressCachePath: './.faucet/cached-addresses.json',

    // CORS settings
    cors: {
      credentials: true,
      methods: ['GET', 'POST'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    }
  },

  // Deployment settings
  deployment: {
    artifactsDir: './deployments',
    forgeConfig: './foundry.toml',
    autoMintTokens: true,  // Automatically mint tokens to faucet on deployment
    verifyContracts: false,  // Skip Etherscan verification for devnets
  },

  // Frontend settings
  frontend: {
    buildDir: './dist',
    publicPath: '/',
    api: {
      baseUrl: process.env.API_URL || 'http://localhost:8088',
    }
  }
};