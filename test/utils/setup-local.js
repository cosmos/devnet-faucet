#!/usr/bin/env node

/**
 * Setup script for local testing
 * Starts a local network and deploys contracts
 */

import { localNetwork } from './local-network.js';
import { execSync } from 'child_process';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load test environment
dotenv.config({ path: path.join(__dirname, '..', '..', '.env.test') });

async function setup() {
  console.log('\n🚀 Setting up local test environment\n');

  try {
    // Check if network is already running
    try {
      const testResponse = await fetch('http://localhost:8545');
      console.log('Local network already running');
    } catch (error) {
      // Start local network
      console.log('Starting local network...');
      try {
        await localNetwork.startAnvil();
        console.log('Anvil started successfully');
      } catch (anvilError) {
        console.log('Anvil not available, trying Hardhat...');
        await localNetwork.startHardhat();
        console.log('Hardhat started successfully');
      }
    }

    // Connect to network
    await localNetwork.connect();
    console.log('Connected to local network');

    // Compile contracts
    console.log('\nCompiling contracts...');
    execSync('forge build', { stdio: 'inherit' });

    // Deploy contracts
    console.log('\nDeploying contracts...');
    execSync('NODE_ENV=test npm run deploy', {
      stdio: 'inherit',
      env: { ...process.env, NODE_ENV: 'test' }
    });

    console.log('\n✅ Test environment ready!\n');
    console.log('You can now run tests with: npm test');
    console.log('Or run individual test suites:');
    console.log('  - npm run test:contracts');
    console.log('  - npm run test:api');
    console.log('  - npm run test:integration');

    // Keep network running
    console.log('\nPress Ctrl+C to stop the local network');
    process.on('SIGINT', async () => {
      console.log('\nStopping local network...');
      await localNetwork.stop();
      process.exit(0);
    });

  } catch (error) {
    console.error('Setup failed:', error);
    await localNetwork.stop();
    process.exit(1);
  }
}

// Run setup if called directly
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  setup();
}

export default setup;