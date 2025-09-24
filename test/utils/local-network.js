/**
 * Local network utilities for testing
 * Provides helpers for starting/stopping local blockchain
 */

import { spawn } from 'child_process';
import { ethers } from 'ethers';
import path from 'path';
import fs from 'fs';

export class LocalNetwork {
  constructor() {
    this.process = null;
    this.provider = null;
    this.accounts = [];
    this.rpcUrl = 'http://localhost:8545';
  }

  /**
   * Start local Hardhat network
   */
  async startHardhat() {
    console.log('Starting Hardhat network...');

    return new Promise((resolve, reject) => {
      // Start Hardhat node
      this.process = spawn('npx', ['hardhat', 'node'], {
        stdio: 'pipe',
        detached: false,
      });

      let started = false;

      this.process.stdout.on('data', (data) => {
        const output = data.toString();
        console.log('Hardhat:', output);

        // Look for the started message
        if (!started && output.includes('Started HTTP')) {
          started = true;
          setTimeout(() => resolve(), 1000); // Give it a second to fully start
        }
      });

      this.process.stderr.on('data', (data) => {
        console.error('Hardhat Error:', data.toString());
      });

      this.process.on('error', (error) => {
        reject(error);
      });

      // Timeout after 10 seconds
      setTimeout(() => {
        if (!started) {
          reject(new Error('Hardhat failed to start within 10 seconds'));
        }
      }, 10000);
    });
  }

  /**
   * Start local Anvil network (Foundry)
   */
  async startAnvil() {
    console.log('Starting Anvil network...');

    return new Promise((resolve, reject) => {
      // Start Anvil with deterministic accounts
      this.process = spawn('anvil', [
        '--mnemonic', 'test test test test test test test test test test test junk',
        '--accounts', '10',
        '--balance', '10000',
        '--port', '8545',
      ], {
        stdio: 'pipe',
        detached: false,
      });

      let started = false;

      this.process.stdout.on('data', (data) => {
        const output = data.toString();

        // Look for the listening message
        if (!started && output.includes('Listening')) {
          started = true;
          console.log('Anvil started successfully');
          setTimeout(() => resolve(), 500);
        }
      });

      this.process.stderr.on('data', (data) => {
        console.error('Anvil Error:', data.toString());
      });

      this.process.on('error', (error) => {
        reject(error);
      });

      // Timeout after 5 seconds
      setTimeout(() => {
        if (!started) {
          reject(new Error('Anvil failed to start within 5 seconds'));
        }
      }, 5000);
    });
  }

  /**
   * Connect to the local network
   */
  async connect() {
    this.provider = new ethers.JsonRpcProvider(this.rpcUrl);

    // Wait for provider to be ready
    await this.provider.getNetwork();

    // Get test accounts
    this.accounts = await this.getTestAccounts();

    console.log(`Connected to local network at ${this.rpcUrl}`);
    console.log(`Available accounts: ${this.accounts.length}`);

    return this.provider;
  }

  /**
   * Get test accounts with private keys
   */
  async getTestAccounts() {
    // Standard test mnemonic
    const mnemonic = 'test test test test test test test test test test test junk';

    const accounts = [];
    for (let i = 0; i < 10; i++) {
      const wallet = ethers.HDNodeWallet.fromPhrase(mnemonic, `m/44'/60'/0'/0/${i}`);
      accounts.push({
        address: wallet.address,
        privateKey: wallet.privateKey,
        signer: wallet.connect(this.provider),
      });
    }

    return accounts;
  }

  /**
   * Deploy a contract
   */
  async deployContract(contractName, args = []) {
    const artifactPath = path.join(
      process.cwd(),
      'out',
      `${contractName}.sol`,
      `${contractName}.json`
    );

    if (!fs.existsSync(artifactPath)) {
      throw new Error(`Contract artifact not found: ${artifactPath}`);
    }

    const artifact = JSON.parse(fs.readFileSync(artifactPath, 'utf8'));

    const factory = new ethers.ContractFactory(
      artifact.abi,
      artifact.bytecode.object,
      this.accounts[0].signer
    );

    const contract = await factory.deploy(...args);
    await contract.waitForDeployment();

    return contract;
  }

  /**
   * Fund an address with ETH
   */
  async fundAddress(address, amount = '10') {
    const signer = this.accounts[0].signer;
    const tx = await signer.sendTransaction({
      to: address,
      value: ethers.parseEther(amount),
    });
    await tx.wait();
    return tx;
  }

  /**
   * Stop the local network
   */
  async stop() {
    if (this.process) {
      console.log('Stopping local network...');
      this.process.kill('SIGTERM');
      this.process = null;
    }
    if (this.provider) {
      await this.provider.destroy();
      this.provider = null;
    }
  }

  /**
   * Take a snapshot of the current state
   */
  async snapshot() {
    const result = await this.provider.send('evm_snapshot', []);
    return result;
  }

  /**
   * Revert to a snapshot
   */
  async revert(snapshotId) {
    const result = await this.provider.send('evm_revert', [snapshotId]);
    return result;
  }

  /**
   * Mine a block
   */
  async mineBlock() {
    await this.provider.send('evm_mine', []);
  }

  /**
   * Increase time
   */
  async increaseTime(seconds) {
    await this.provider.send('evm_increaseTime', [seconds]);
    await this.mineBlock();
  }
}

// Singleton instance
export const localNetwork = new LocalNetwork();