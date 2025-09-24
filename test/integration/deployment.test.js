/**
 * Integration test for deployment process
 */

import { ethers } from 'ethers';
import { localNetwork } from '../utils/local-network.js';
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';

describe('Deployment Integration', () => {
  let provider;
  let signer;
  let deployedContracts = {};

  beforeAll(async () => {
    // Start local network
    try {
      await localNetwork.startAnvil();
    } catch (error) {
      console.log('Anvil not available, trying Hardhat...');
      await localNetwork.startHardhat();
    }

    provider = await localNetwork.connect();
    const accounts = await localNetwork.getTestAccounts();
    signer = accounts[0].signer;

    // Compile contracts
    console.log('Compiling contracts...');
    execSync('forge build', { stdio: 'inherit' });
  });

  afterAll(async () => {
    await localNetwork.stop();
  });

  describe('Token Deployment', () => {
    it('should deploy WBTC token', async () => {
      const contract = await localNetwork.deployContract('WBTC');
      const address = await contract.getAddress();

      expect(address).toMatch(/^0x[a-fA-F0-9]{40}$/);

      // Check token properties
      const name = await contract.name();
      const symbol = await contract.symbol();
      const decimals = await contract.decimals();

      expect(name).toBe('Wrapped Bitcoin');
      expect(symbol).toBe('WBTC');
      expect(decimals).toBe(8n);

      deployedContracts.wbtc = contract;
    });

    it('should deploy PEPE token', async () => {
      const contract = await localNetwork.deployContract('PEPE');
      const address = await contract.getAddress();

      expect(address).toMatch(/^0x[a-fA-F0-9]{40}$/);

      const symbol = await contract.symbol();
      const decimals = await contract.decimals();

      expect(symbol).toBe('PEPE');
      expect(decimals).toBe(18n);

      deployedContracts.pepe = contract;
    });

    it('should deploy USDT token', async () => {
      const contract = await localNetwork.deployContract('USDT');
      const address = await contract.getAddress();

      expect(address).toMatch(/^0x[a-fA-F0-9]{40}$/);

      const symbol = await contract.symbol();
      const decimals = await contract.decimals();

      expect(symbol).toBe('USDT');
      expect(decimals).toBe(6n);

      deployedContracts.usdt = contract;
    });
  });

  describe('AtomicMultiSend Deployment', () => {
    it('should deploy AtomicMultiSend contract', async () => {
      const contract = await localNetwork.deployContract('AtomicMultiSend');
      const address = await contract.getAddress();

      expect(address).toMatch(/^0x[a-fA-F0-9]{40}$/);

      deployedContracts.atomicMultiSend = contract;
    });
  });

  describe('Token Minting', () => {
    it('should mint tokens to faucet', async () => {
      const faucetAddress = await signer.getAddress();

      // Mint WBTC
      const wbtcAmount = ethers.parseUnits('100', 8); // 100 WBTC
      await deployedContracts.wbtc.mint(faucetAddress, wbtcAmount);

      const wbtcBalance = await deployedContracts.wbtc.balanceOf(faucetAddress);
      expect(wbtcBalance).toBe(wbtcAmount);

      // Mint PEPE
      const pepeAmount = ethers.parseUnits('1000000', 18); // 1M PEPE
      await deployedContracts.pepe.mint(faucetAddress, pepeAmount);

      const pepeBalance = await deployedContracts.pepe.balanceOf(faucetAddress);
      expect(pepeBalance).toBe(pepeAmount);

      // Mint USDT
      const usdtAmount = ethers.parseUnits('100000', 6); // 100k USDT
      await deployedContracts.usdt.mint(faucetAddress, usdtAmount);

      const usdtBalance = await deployedContracts.usdt.balanceOf(faucetAddress);
      expect(usdtBalance).toBe(usdtAmount);
    });
  });

  describe('Approval Setup', () => {
    it('should set approvals for AtomicMultiSend', async () => {
      const atomicMultiSendAddress = await deployedContracts.atomicMultiSend.getAddress();
      const maxApproval = ethers.MaxUint256;

      // Approve WBTC
      await deployedContracts.wbtc.approve(atomicMultiSendAddress, maxApproval);
      const wbtcAllowance = await deployedContracts.wbtc.allowance(
        await signer.getAddress(),
        atomicMultiSendAddress
      );
      expect(wbtcAllowance).toBe(maxApproval);

      // Approve PEPE
      await deployedContracts.pepe.approve(atomicMultiSendAddress, maxApproval);
      const pepeAllowance = await deployedContracts.pepe.allowance(
        await signer.getAddress(),
        atomicMultiSendAddress
      );
      expect(pepeAllowance).toBe(maxApproval);

      // Approve USDT
      await deployedContracts.usdt.approve(atomicMultiSendAddress, maxApproval);
      const usdtAllowance = await deployedContracts.usdt.allowance(
        await signer.getAddress(),
        atomicMultiSendAddress
      );
      expect(usdtAllowance).toBe(maxApproval);
    });
  });

  describe('Batch Transfer', () => {
    it('should execute batch transfer successfully', async () => {
      const recipient = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';

      const tokens = [
        await deployedContracts.wbtc.getAddress(),
        await deployedContracts.pepe.getAddress(),
        await deployedContracts.usdt.getAddress(),
      ];

      const amounts = [
        ethers.parseUnits('1', 8),    // 1 WBTC
        ethers.parseUnits('1000', 18), // 1000 PEPE
        ethers.parseUnits('100', 6),   // 100 USDT
      ];

      // Execute batch transfer
      await deployedContracts.atomicMultiSend.batchTransfer(
        recipient,
        tokens,
        amounts
      );

      // Verify balances
      const wbtcBalance = await deployedContracts.wbtc.balanceOf(recipient);
      const pepeBalance = await deployedContracts.pepe.balanceOf(recipient);
      const usdtBalance = await deployedContracts.usdt.balanceOf(recipient);

      expect(wbtcBalance).toBe(amounts[0]);
      expect(pepeBalance).toBe(amounts[1]);
      expect(usdtBalance).toBe(amounts[2]);
    });
  });

  describe('Deployment Artifacts', () => {
    it('should save deployment artifacts', async () => {
      const deployment = {
        network: 'localhost',
        chainId: 31337,
        timestamp: new Date().toISOString(),
        atomicMultiSend: await deployedContracts.atomicMultiSend.getAddress(),
        tokens: [
          { symbol: 'WBTC', address: await deployedContracts.wbtc.getAddress() },
          { symbol: 'PEPE', address: await deployedContracts.pepe.getAddress() },
          { symbol: 'USDT', address: await deployedContracts.usdt.getAddress() },
        ],
        deployer: await signer.getAddress(),
      };

      const deploymentDir = path.join(process.cwd(), 'deployments', 'test');
      if (!fs.existsSync(deploymentDir)) {
        fs.mkdirSync(deploymentDir, { recursive: true });
      }

      const deploymentFile = path.join(deploymentDir, 'test-deployment.json');
      fs.writeFileSync(deploymentFile, JSON.stringify(deployment, null, 2));

      // Verify file was created
      expect(fs.existsSync(deploymentFile)).toBe(true);

      // Verify contents
      const saved = JSON.parse(fs.readFileSync(deploymentFile, 'utf8'));
      expect(saved.atomicMultiSend).toBe(deployment.atomicMultiSend);
      expect(saved.tokens).toHaveLength(3);
    });
  });
});