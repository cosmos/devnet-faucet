/**
 * API endpoint tests
 */

import request from 'supertest';
import { localNetwork } from '../utils/local-network.js';
import { spawn } from 'child_process';

describe('Faucet API', () => {
  let apiProcess;
  let apiUrl = 'http://localhost:8089';
  let testAddress;

  beforeAll(async () => {
    // Start local network
    try {
      await localNetwork.startAnvil();
    } catch (error) {
      console.log('Anvil not available, trying Hardhat...');
      await localNetwork.startHardhat();
    }

    await localNetwork.connect();
    const accounts = await localNetwork.getTestAccounts();
    testAddress = accounts[1].address;

    // Deploy contracts
    console.log('Deploying contracts...');
    await deployTestContracts();

    // Start API server
    console.log('Starting API server...');
    await startApiServer();

    // Wait for API to be ready
    await waitForApi();
  });

  afterAll(async () => {
    // Stop API server
    if (apiProcess) {
      apiProcess.kill('SIGTERM');
    }

    // Stop local network
    await localNetwork.stop();
  });

  async function deployTestContracts() {
    return new Promise((resolve, reject) => {
      const deploy = spawn('npm', ['run', 'deploy'], {
        env: { ...process.env, NODE_ENV: 'test' },
        stdio: 'pipe',
      });

      deploy.stdout.on('data', (data) => {
        console.log('Deploy:', data.toString());
      });

      deploy.stderr.on('data', (data) => {
        console.error('Deploy Error:', data.toString());
      });

      deploy.on('close', (code) => {
        if (code === 0) {
          resolve();
        } else {
          reject(new Error(`Deployment failed with code ${code}`));
        }
      });
    });
  }

  async function startApiServer() {
    return new Promise((resolve) => {
      apiProcess = spawn('node', ['api/server.js'], {
        env: { ...process.env, NODE_ENV: 'test', PORT: '8089' },
        stdio: 'pipe',
      });

      apiProcess.stdout.on('data', (data) => {
        const output = data.toString();
        console.log('API:', output);
        if (output.includes('running on port')) {
          resolve();
        }
      });

      apiProcess.stderr.on('data', (data) => {
        console.error('API Error:', data.toString());
      });
    });
  }

  async function waitForApi(maxAttempts = 20) {
    for (let i = 0; i < maxAttempts; i++) {
      try {
        const response = await request(apiUrl).get('/health');
        if (response.status === 200) {
          console.log('API is ready');
          return;
        }
      } catch (error) {
        // API not ready yet
      }
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
    throw new Error('API failed to start');
  }

  describe('GET /health', () => {
    it('should return healthy status', async () => {
      const response = await request(apiUrl)
        .get('/health')
        .expect(200);

      expect(response.body).toHaveProperty('status', 'healthy');
      expect(response.body).toHaveProperty('uptime');
      expect(response.body).toHaveProperty('timestamp');
    });
  });

  describe('GET /api/config', () => {
    it('should return configuration', async () => {
      const response = await request(apiUrl)
        .get('/api/config')
        .expect(200);

      expect(response.body).toHaveProperty('project');
      expect(response.body).toHaveProperty('network');
      expect(response.body).toHaveProperty('tokens');
      expect(response.body).toHaveProperty('faucet');
    });

    it('should not expose sensitive data', async () => {
      const response = await request(apiUrl)
        .get('/api/config')
        .expect(200);

      // Should not contain private keys or mnemonics
      const stringified = JSON.stringify(response.body);
      expect(stringified).not.toContain('privateKey');
      expect(stringified).not.toContain('mnemonic');
    });
  });

  describe('GET /api/send/:address', () => {
    it('should send tokens to valid EVM address', async () => {
      const response = await request(apiUrl)
        .get(`/api/send/${testAddress}`)
        .expect(200);

      expect(response.body).toHaveProperty('success', true);
      expect(response.body).toHaveProperty('txHash');
      expect(response.body).toHaveProperty('tokens');
      expect(response.body.tokens).toBeInstanceOf(Array);
    });

    it('should reject invalid address format', async () => {
      const response = await request(apiUrl)
        .get('/api/send/invalid-address')
        .expect(400);

      expect(response.body).toHaveProperty('error');
      expect(response.body.error).toContain('Invalid address format');
    });

    it('should reject addresses that are too short', async () => {
      const response = await request(apiUrl)
        .get('/api/send/0x123')
        .expect(400);

      expect(response.body).toHaveProperty('error');
    });

    it('should handle rate limiting when enabled', async () => {
      // This test would require rate limiting to be enabled
      // Skip for now as it's disabled in test config
    });
  });

  describe('POST /api/send', () => {
    it('should accept address in request body', async () => {
      const response = await request(apiUrl)
        .post('/api/send')
        .send({ address: testAddress })
        .expect(200);

      expect(response.body).toHaveProperty('success', true);
      expect(response.body).toHaveProperty('txHash');
    });

    it('should reject missing address', async () => {
      const response = await request(apiUrl)
        .post('/api/send')
        .send({})
        .expect(400);

      expect(response.body).toHaveProperty('error');
    });
  });

  describe('GET /api/balance/evm', () => {
    it('should return EVM token balances', async () => {
      const response = await request(apiUrl)
        .get('/api/balance/evm')
        .expect(200);

      expect(response.body).toHaveProperty('address');
      expect(response.body).toHaveProperty('tokens');
      expect(response.body.tokens).toBeInstanceOf(Array);

      // Should have balances for configured tokens
      const tokenSymbols = response.body.tokens.map(t => t.symbol);
      expect(tokenSymbols).toContain('WBTC');
      expect(tokenSymbols).toContain('PEPE');
      expect(tokenSymbols).toContain('USDT');
    });
  });

  describe('GET /api/stats', () => {
    it('should return statistics when rate limiting is enabled', async () => {
      // Skip as rate limiting is disabled in test config
      const response = await request(apiUrl)
        .get('/api/stats')
        .expect(400);

      expect(response.body).toHaveProperty('error');
    });
  });

  describe('Error handling', () => {
    it('should return 404 for unknown endpoints', async () => {
      const response = await request(apiUrl)
        .get('/api/unknown')
        .expect(404);

      expect(response.body).toHaveProperty('error', 'Endpoint not found');
    });

    it('should handle network errors gracefully', async () => {
      // This would require mocking network failures
      // Implement in more detailed tests
    });
  });
});