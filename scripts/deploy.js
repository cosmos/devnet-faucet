#!/usr/bin/env node

/**
 * Unified deployment script for the faucet system
 * Deploys contracts, sets up approvals, and mints tokens automatically
 */

import 'dotenv/config';
import { ethers } from 'ethers';
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';
import configManager from '../src/ConfigManager.js';
import SecureKeyManager from '../src/SecureKeyManager.js';
import logger, {
  logProcessStart,
  logProcessComplete,
  logProcessError,
  logDeployment,
  logTransaction
} from '../src/utils/logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

class DeploymentManager {
  constructor() {
    this.config = null;
    this.keyManager = null;
    this.provider = null;
    this.signer = null;
    this.deployedContracts = {};
  }

  /**
   * Main deployment function
   */
  async deploy() {
    try {
      console.log('\n🚀 Starting Faucet Deployment\n');
      logProcessStart('Deployment');

      // Initialize
      await this.initialize();

      // Compile contracts
      await this.compileContracts();

      // Deploy token contracts
      await this.deployTokens();

      // Deploy AtomicMultiSend
      await this.deployAtomicMultiSend();

      // Mint tokens to faucet
      await this.mintTokens();

      // Setup approvals
      await this.setupApprovals();

      // Save deployment artifacts
      await this.saveDeployment();

      // Verify deployment
      await this.verifyDeployment();

      logProcessComplete('Deployment', {
        tokens: Object.keys(this.deployedContracts.tokens || {}),
        atomicMultiSend: this.deployedContracts.atomicMultiSend
      });

      console.log('\n✅ Deployment completed successfully!\n');
      process.exit(0);

    } catch (error) {
      logProcessError('Deployment', error);
      console.error('\n❌ Deployment failed:', error.message);
      process.exit(1);
    }
  }

  /**
   * Initialize configuration and services
   */
  async initialize() {
    try {
      logProcessStart('DeploymentManager.initialize');

      // Load configuration
      this.config = await configManager.initialize();

      // Initialize key manager
      this.keyManager = new SecureKeyManager();
      await this.keyManager.initialize();

      // Setup provider and signer
      const rpcUrl = this.config.network.endpoints.evm.rpc;
      this.provider = new ethers.JsonRpcProvider(rpcUrl);

      // Get private key and create signer
      const privateKey = this.keyManager.getPrivateKeyHex();
      this.signer = new ethers.Wallet(privateKey, this.provider);

      const faucetAddress = await this.signer.getAddress();
      const balance = await this.provider.getBalance(faucetAddress);

      logger.info('Deployment configuration', {
        network: this.config.network.name,
        chainId: this.config.network.chainId,
        faucetAddress,
        balance: ethers.formatEther(balance) + ' ETH'
      });

      logProcessComplete('DeploymentManager.initialize');
    } catch (error) {
      logProcessError('DeploymentManager.initialize', error);
      throw error;
    }
  }

  /**
   * Compile Solidity contracts
   */
  async compileContracts() {
    try {
      logProcessStart('DeploymentManager.compileContracts');

      console.log('📦 Compiling contracts...');
      execSync('forge build', { stdio: 'inherit' });

      logProcessComplete('DeploymentManager.compileContracts');
    } catch (error) {
      logProcessError('DeploymentManager.compileContracts', error);
      throw new Error('Failed to compile contracts. Make sure Foundry is installed.');
    }
  }

  /**
   * Deploy token contracts
   */
  async deployTokens() {
    try {
      logProcessStart('DeploymentManager.deployTokens');

      this.deployedContracts.tokens = {};
      const faucetAddress = await this.signer.getAddress();

      for (const tokenConfig of this.config.tokens) {
        if (!tokenConfig.faucet.enabled) {
          console.log(`⏭️  Skipping ${tokenConfig.symbol} (disabled)`);
          continue;
        }

        console.log(`\n🪙 Deploying ${tokenConfig.symbol}...`);

        // Read compiled contract
        const artifactPath = path.join(
          __dirname,
          '..',
          'out',
          `${tokenConfig.symbol}.sol`,
          `${tokenConfig.symbol}.json`
        );

        if (!fs.existsSync(artifactPath)) {
          throw new Error(`Contract artifact not found for ${tokenConfig.symbol}: ${artifactPath}`);
        }

        const artifact = JSON.parse(fs.readFileSync(artifactPath, 'utf8'));

        // Deploy contract
        const factory = new ethers.ContractFactory(
          artifact.abi,
          artifact.bytecode.object,
          this.signer
        );

        const contract = await factory.deploy();
        await contract.waitForDeployment();
        const address = await contract.getAddress();

        this.deployedContracts.tokens[tokenConfig.symbol] = {
          address,
          contract,
          abi: artifact.abi
        };

        logDeployment(tokenConfig.symbol, address, {
          decimals: tokenConfig.decimals,
          mintAmount: tokenConfig.faucet.mintOnDeploy
        });

        console.log(`✅ ${tokenConfig.symbol} deployed at: ${address}`);
      }

      logProcessComplete('DeploymentManager.deployTokens', {
        deployedCount: Object.keys(this.deployedContracts.tokens).length
      });
    } catch (error) {
      logProcessError('DeploymentManager.deployTokens', error);
      throw error;
    }
  }

  /**
   * Deploy AtomicMultiSend contract
   */
  async deployAtomicMultiSend() {
    try {
      logProcessStart('DeploymentManager.deployAtomicMultiSend');

      console.log('\n📡 Deploying AtomicMultiSend...');

      const artifactPath = path.join(
        __dirname,
        '..',
        'out',
        'AtomicMultiSend.sol',
        'AtomicMultiSend.json'
      );

      if (!fs.existsSync(artifactPath)) {
        throw new Error(`AtomicMultiSend artifact not found: ${artifactPath}`);
      }

      const artifact = JSON.parse(fs.readFileSync(artifactPath, 'utf8'));

      const factory = new ethers.ContractFactory(
        artifact.abi,
        artifact.bytecode.object,
        this.signer
      );

      const contract = await factory.deploy();
      await contract.waitForDeployment();
      const address = await contract.getAddress();

      this.deployedContracts.atomicMultiSend = address;

      logDeployment('AtomicMultiSend', address);
      console.log(`✅ AtomicMultiSend deployed at: ${address}`);

      logProcessComplete('DeploymentManager.deployAtomicMultiSend');
    } catch (error) {
      logProcessError('DeploymentManager.deployAtomicMultiSend', error);
      throw error;
    }
  }

  /**
   * Mint tokens to faucet wallet
   */
  async mintTokens() {
    try {
      logProcessStart('DeploymentManager.mintTokens');

      const faucetAddress = await this.signer.getAddress();

      for (const tokenConfig of this.config.tokens) {
        if (!tokenConfig.faucet.enabled || !tokenConfig.faucet.mintOnDeploy) {
          continue;
        }

        const tokenContract = this.deployedContracts.tokens[tokenConfig.symbol];
        if (!tokenContract) {
          continue;
        }

        console.log(`\n💰 Minting ${tokenConfig.symbol} to faucet...`);

        // Check if token has mint function
        const contract = tokenContract.contract;

        try {
          // Try to mint tokens
          const mintAmount = ethers.parseUnits(
            tokenConfig.faucet.mintOnDeploy.toString(),
            0  // Raw amount, not using decimals
          );

          const tx = await contract.mint(faucetAddress, mintAmount);
          const receipt = await tx.wait();

          logTransaction('mint', receipt.hash, {
            token: tokenConfig.symbol,
            amount: tokenConfig.faucet.mintOnDeploy,
            recipient: faucetAddress
          });

          console.log(`✅ Minted ${tokenConfig.faucet.mintOnDeploy} ${tokenConfig.symbol}`);

          // Verify balance
          const balance = await contract.balanceOf(faucetAddress);
          const formattedBalance = ethers.formatUnits(balance, tokenConfig.decimals);
          console.log(`   Balance: ${formattedBalance} ${tokenConfig.symbol}`);

        } catch (error) {
          if (error.message.includes('mint')) {
            console.log(`⚠️  ${tokenConfig.symbol} does not support minting or not owner`);
          } else {
            throw error;
          }
        }
      }

      logProcessComplete('DeploymentManager.mintTokens');
    } catch (error) {
      logProcessError('DeploymentManager.mintTokens', error);
      throw error;
    }
  }

  /**
   * Setup token approvals for AtomicMultiSend
   */
  async setupApprovals() {
    try {
      logProcessStart('DeploymentManager.setupApprovals');

      const atomicMultiSendAddress = this.deployedContracts.atomicMultiSend;

      for (const tokenConfig of this.config.tokens) {
        if (!tokenConfig.faucet.enabled) {
          continue;
        }

        const tokenContract = this.deployedContracts.tokens[tokenConfig.symbol];
        if (!tokenContract) {
          continue;
        }

        console.log(`\n🔓 Setting approval for ${tokenConfig.symbol}...`);

        const contract = tokenContract.contract;

        // Set unlimited approval
        const maxApproval = ethers.MaxUint256;
        const tx = await contract.approve(atomicMultiSendAddress, maxApproval);
        const receipt = await tx.wait();

        logTransaction('approval', receipt.hash, {
          token: tokenConfig.symbol,
          spender: atomicMultiSendAddress,
          amount: 'unlimited'
        });

        console.log(`✅ Approval set for ${tokenConfig.symbol}`);
      }

      logProcessComplete('DeploymentManager.setupApprovals');
    } catch (error) {
      logProcessError('DeploymentManager.setupApprovals', error);
      throw error;
    }
  }

  /**
   * Save deployment artifacts
   */
  async saveDeployment() {
    try {
      logProcessStart('DeploymentManager.saveDeployment');

      const deployment = {
        network: this.config.network.name,
        chainId: this.config.network.chainId,
        timestamp: new Date().toISOString(),
        atomicMultiSend: this.deployedContracts.atomicMultiSend,
        tokens: Object.entries(this.deployedContracts.tokens).map(([symbol, data]) => ({
          symbol,
          address: data.address
        })),
        deployer: await this.signer.getAddress()
      };

      await configManager.saveDeployedAddresses(deployment);

      console.log('\n📁 Deployment artifacts saved');
      logProcessComplete('DeploymentManager.saveDeployment');
    } catch (error) {
      logProcessError('DeploymentManager.saveDeployment', error);
      throw error;
    }
  }

  /**
   * Verify deployment
   */
  async verifyDeployment() {
    try {
      logProcessStart('DeploymentManager.verifyDeployment');

      console.log('\n🔍 Verifying deployment...');

      // Check AtomicMultiSend
      const atomicMultiSendCode = await this.provider.getCode(this.deployedContracts.atomicMultiSend);
      if (atomicMultiSendCode === '0x') {
        throw new Error('AtomicMultiSend not deployed');
      }

      // Check tokens
      for (const [symbol, data] of Object.entries(this.deployedContracts.tokens)) {
        const code = await this.provider.getCode(data.address);
        if (code === '0x') {
          throw new Error(`${symbol} not deployed`);
        }
      }

      console.log('✅ All contracts verified');
      logProcessComplete('DeploymentManager.verifyDeployment');
    } catch (error) {
      logProcessError('DeploymentManager.verifyDeployment', error);
      throw error;
    }
  }
}

// Run deployment
const deployer = new DeploymentManager();
deployer.deploy();