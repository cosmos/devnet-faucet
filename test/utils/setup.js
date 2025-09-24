/**
 * Jest setup file
 * Runs before all tests
 */

import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load test environment variables
dotenv.config({ path: path.join(__dirname, '..', '..', '.env.test') });

// Set test environment
process.env.NODE_ENV = 'test';
process.env.CONFIG_FILE = 'test.config.js';

// Increase timeout for blockchain operations
jest.setTimeout(30000);

// Global test utilities
global.testHelpers = {
  // Test addresses
  TEST_ADDRESSES: {
    evm: [
      '0x70997970C51812dc3A010C7d01b50e0d17dc79C8',
      '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC',
      '0x90F79bf6EB2c4f870365E785982E1f101E93b906',
    ],
    cosmos: [
      'cosmos1qypqxpq9qcrsszgszyfpx9q4zct3sxfq0fzduj',
      'cosmos1qypqxpq9qcrsszgszyfpx9q4zct3sxfqw35wcp',
      'cosmos1qypqxpq9qcrsszgszyfpx9q4zct3sxfqhv3z6g',
    ]
  },

  // Wait for transaction
  waitForTx: async (promise) => {
    const tx = await promise;
    const receipt = await tx.wait();
    return receipt;
  },

  // Sleep utility
  sleep: (ms) => new Promise(resolve => setTimeout(resolve, ms)),

  // Generate random address
  randomAddress: () => {
    const chars = '0123456789abcdef';
    let address = '0x';
    for (let i = 0; i < 40; i++) {
      address += chars[Math.floor(Math.random() * chars.length)];
    }
    return address;
  },
};

// Clean up after tests
afterAll(async () => {
  // Close any open connections
  if (global.testServer) {
    await global.testServer.close();
  }
  if (global.testProvider) {
    await global.testProvider.destroy();
  }
});