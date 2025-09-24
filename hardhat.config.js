/**
 * Hardhat configuration for local testing
 * Used as fallback when Anvil is not available
 */

module.exports = {
  defaultNetwork: "hardhat",
  networks: {
    hardhat: {
      chainId: 31337,
      accounts: {
        mnemonic: "test test test test test test test test test test test junk",
        count: 10,
        initialBalance: "10000000000000000000000", // 10,000 ETH
      },
      mining: {
        auto: true,
        interval: 0
      }
    },
    localhost: {
      url: "http://localhost:8545",
      chainId: 31337,
    }
  },
  solidity: {
    version: "0.8.19",
    settings: {
      optimizer: {
        enabled: true,
        runs: 200
      }
    }
  },
  paths: {
    sources: "./src",
    tests: "./test/contracts",
    cache: "./cache",
    artifacts: "./artifacts"
  }
};