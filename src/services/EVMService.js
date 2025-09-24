/**
 * EVM blockchain service for handling ERC-20 token distributions
 * Supports contract deployment and atomic multi-send operations
 */

import { Wallet, JsonRpcProvider, Contract, parseEther, parseUnits } from 'ethers';
import fs from 'fs';
import path from 'path';

class EVMService {
    constructor(config, keyManager) {
        this.config = config;
        this.keyManager = keyManager;
        this.provider = null;
        this.wallet = null;
        this.atomicMultiSend = null;
        this.enabled = false;
        this.contracts = new Map();
    }

    /**
     * Initialize the EVM service if enabled
     */
    async initialize() {
        // Check if EVM features are enabled
        if (!this.config.features?.evm?.enabled) {
            console.log('EVM service disabled by configuration');
            this.enabled = false;
            return false;
        }

        try {
            // Validate required configuration
            const evmEndpoint = this.config.blockchain.endpoints.evm_endpoint;
            if (!evmEndpoint) {
                throw new Error('EVM RPC endpoint not configured');
            }

            // Initialize provider
            this.provider = new JsonRpcProvider(evmEndpoint);

            // Initialize wallet from key manager
            const privateKey = this.keyManager.getPrivateKeyHex();
            this.wallet = new Wallet(privateKey, this.provider);

            // Load AtomicMultiSend contract if enabled
            if (this.config.features?.evm?.atomicMultiSend) {
                await this.loadAtomicMultiSend();
            }

            this.enabled = true;
            console.log('EVM service initialized successfully');
            console.log('EVM address:', this.wallet.address);

            return true;
        } catch (error) {
            console.error('Failed to initialize EVM service:', error.message);
            this.enabled = false;
            return false;
        }
    }

    /**
     * Load AtomicMultiSend contract
     */
    async loadAtomicMultiSend() {
        const contractAddress = this.config.blockchain.contracts?.atomicMultiSend;
        if (!contractAddress) {
            console.warn('AtomicMultiSend contract address not configured');
            return false;
        }

        try {
            // Load contract ABI
            const abiPath = path.join(process.cwd(), 'deployments', 'AtomicMultiSend.json');
            if (!fs.existsSync(abiPath)) {
                console.warn('AtomicMultiSend ABI not found');
                return false;
            }

            const deployment = JSON.parse(fs.readFileSync(abiPath, 'utf8'));
            this.atomicMultiSend = new Contract(
                contractAddress,
                deployment.abi,
                this.wallet
            );

            console.log('AtomicMultiSend contract loaded:', contractAddress);
            return true;
        } catch (error) {
            console.error('Failed to load AtomicMultiSend:', error);
            return false;
        }
    }

    /**
     * Check if service is enabled and ready
     */
    isEnabled() {
        return this.enabled && this.provider !== null;
    }

    /**
     * Get balance for native token
     */
    async getNativeBalance(address = null) {
        if (!this.isEnabled()) {
            throw new Error('EVM service not enabled');
        }

        try {
            const targetAddress = address || this.wallet.address;
            const balance = await this.provider.getBalance(targetAddress);
            return balance;
        } catch (error) {
            console.error('Failed to get native balance:', error);
            throw error;
        }
    }

    /**
     * Get ERC-20 token balance
     */
    async getTokenBalance(tokenAddress, address = null) {
        if (!this.isEnabled()) {
            throw new Error('EVM service not enabled');
        }

        try {
            const targetAddress = address || this.wallet.address;

            // ERC-20 ABI for balanceOf
            const abi = ['function balanceOf(address) view returns (uint256)'];
            const contract = new Contract(tokenAddress, abi, this.provider);

            const balance = await contract.balanceOf(targetAddress);
            return balance;
        } catch (error) {
            console.error('Failed to get token balance:', error);
            throw error;
        }
    }

    /**
     * Send native tokens
     */
    async sendNativeTokens(recipientAddress, amount) {
        if (!this.isEnabled()) {
            throw new Error('EVM service not enabled');
        }

        if (!this.config.features?.evm?.distributeTokens) {
            throw new Error('Token distribution is disabled');
        }

        try {
            // Validate address
            if (!this.isValidEVMAddress(recipientAddress)) {
                throw new Error('Invalid EVM address');
            }

            // Send transaction
            const tx = await this.wallet.sendTransaction({
                to: recipientAddress,
                value: parseEther(amount.toString()),
                gasLimit: this.config.blockchain.tx.fee.evm?.gasLimit || 21000,
                gasPrice: this.config.blockchain.tx.fee.evm?.gasPrice || undefined
            });

            // Wait for confirmation
            const receipt = await tx.wait();

            return {
                success: true,
                txHash: receipt.hash,
                blockNumber: receipt.blockNumber,
                gasUsed: receipt.gasUsed.toString()
            };
        } catch (error) {
            console.error('Failed to send native tokens:', error);
            throw error;
        }
    }

    /**
     * Send ERC-20 tokens using direct transfer
     */
    async sendERC20Token(tokenAddress, recipientAddress, amount, decimals = 18) {
        if (!this.isEnabled()) {
            throw new Error('EVM service not enabled');
        }

        if (!this.config.features?.evm?.distributeTokens) {
            throw new Error('Token distribution is disabled');
        }

        try {
            // ERC-20 ABI for transfer
            const abi = ['function transfer(address to, uint256 amount) returns (bool)'];
            const contract = new Contract(tokenAddress, abi, this.wallet);

            // Parse amount with decimals
            const parsedAmount = parseUnits(amount.toString(), decimals);

            // Send transaction
            const tx = await contract.transfer(recipientAddress, parsedAmount, {
                gasLimit: this.config.blockchain.tx.fee.evm?.gasLimit || 100000,
                gasPrice: this.config.blockchain.tx.fee.evm?.gasPrice || undefined
            });

            // Wait for confirmation
            const receipt = await tx.wait();

            return {
                success: true,
                txHash: receipt.hash,
                blockNumber: receipt.blockNumber,
                gasUsed: receipt.gasUsed.toString()
            };
        } catch (error) {
            console.error('Failed to send ERC-20 token:', error);
            throw error;
        }
    }

    /**
     * Send multiple ERC-20 tokens using AtomicMultiSend
     */
    async sendMultipleTokens(recipientAddress, tokenDistributions) {
        if (!this.isEnabled()) {
            throw new Error('EVM service not enabled');
        }

        if (!this.config.features?.evm?.atomicMultiSend) {
            throw new Error('AtomicMultiSend is disabled');
        }

        if (!this.atomicMultiSend) {
            throw new Error('AtomicMultiSend contract not loaded');
        }

        try {
            // Validate address
            if (!this.isValidEVMAddress(recipientAddress)) {
                throw new Error('Invalid EVM address');
            }

            // Prepare token arrays
            const tokenAddresses = [];
            const amounts = [];

            for (const dist of tokenDistributions) {
                tokenAddresses.push(dist.address);
                amounts.push(parseUnits(dist.amount.toString(), dist.decimals || 18));
            }

            // Call distributeTokens function
            const tx = await this.atomicMultiSend.distributeTokens(
                recipientAddress,
                tokenAddresses,
                amounts,
                {
                    gasLimit: this.config.blockchain.tx.fee.evm?.gasLimit || 300000,
                    gasPrice: this.config.blockchain.tx.fee.evm?.gasPrice || undefined
                }
            );

            // Wait for confirmation
            const receipt = await tx.wait();

            return {
                success: true,
                txHash: receipt.hash,
                blockNumber: receipt.blockNumber,
                gasUsed: receipt.gasUsed.toString(),
                tokens: tokenDistributions.length
            };
        } catch (error) {
            console.error('Failed to send multiple tokens:', error);
            throw error;
        }
    }

    /**
     * Deploy a contract (if enabled)
     */
    async deployContract(bytecode, abi, ...args) {
        if (!this.isEnabled()) {
            throw new Error('EVM service not enabled');
        }

        if (!this.config.features?.evm?.deployContracts) {
            throw new Error('Contract deployment is disabled');
        }

        try {
            const factory = new ContractFactory(abi, bytecode, this.wallet);
            const contract = await factory.deploy(...args);
            await contract.waitForDeployment();

            return {
                address: await contract.getAddress(),
                deploymentTx: contract.deploymentTransaction().hash,
                contract
            };
        } catch (error) {
            console.error('Failed to deploy contract:', error);
            throw error;
        }
    }

    /**
     * Check token allowance
     */
    async checkAllowance(tokenAddress, spender) {
        if (!this.isEnabled()) {
            return BigInt(0);
        }

        try {
            const abi = ['function allowance(address owner, address spender) view returns (uint256)'];
            const contract = new Contract(tokenAddress, abi, this.provider);
            const allowance = await contract.allowance(this.wallet.address, spender);
            return allowance;
        } catch (error) {
            console.error('Failed to check allowance:', error);
            return BigInt(0);
        }
    }

    /**
     * Approve token spending
     */
    async approveToken(tokenAddress, spender, amount) {
        if (!this.isEnabled()) {
            throw new Error('EVM service not enabled');
        }

        try {
            const abi = ['function approve(address spender, uint256 amount) returns (bool)'];
            const contract = new Contract(tokenAddress, abi, this.wallet);

            const tx = await contract.approve(spender, amount, {
                gasLimit: this.config.blockchain.tx.fee.evm?.gasLimit || 100000,
                gasPrice: this.config.blockchain.tx.fee.evm?.gasPrice || undefined
            });

            const receipt = await tx.wait();
            return receipt;
        } catch (error) {
            console.error('Failed to approve token:', error);
            throw error;
        }
    }

    /**
     * Validate EVM address format
     */
    isValidEVMAddress(address) {
        if (!address || typeof address !== 'string') {
            return false;
        }

        // Check if it's a valid hex address
        return /^0x[a-fA-F0-9]{40}$/.test(address);
    }

    /**
     * Get chain ID
     */
    async getChainId() {
        if (!this.isEnabled()) {
            return null;
        }

        try {
            const network = await this.provider.getNetwork();
            return Number(network.chainId);
        } catch (error) {
            console.error('Failed to get chain ID:', error);
            return null;
        }
    }

    /**
     * Get current block number
     */
    async getBlockNumber() {
        if (!this.isEnabled()) {
            return null;
        }

        try {
            const blockNumber = await this.provider.getBlockNumber();
            return blockNumber;
        } catch (error) {
            console.error('Failed to get block number:', error);
            return null;
        }
    }

    /**
     * Get gas price
     */
    async getGasPrice() {
        if (!this.isEnabled()) {
            return null;
        }

        try {
            const gasPrice = await this.provider.getFeeData();
            return gasPrice;
        } catch (error) {
            console.error('Failed to get gas price:', error);
            return null;
        }
    }

    /**
     * Health check for EVM service
     */
    async healthCheck() {
        if (!this.isEnabled()) {
            return { healthy: false, reason: 'Service disabled' };
        }

        try {
            const [blockNumber, chainId, balance] = await Promise.all([
                this.getBlockNumber(),
                this.getChainId(),
                this.getNativeBalance()
            ]);

            return {
                healthy: true,
                chainId,
                blockNumber,
                balance: balance.toString(),
                address: this.wallet.address,
                enabled: this.enabled,
                features: {
                    deployContracts: this.config.features?.evm?.deployContracts || false,
                    distributeTokens: this.config.features?.evm?.distributeTokens || false,
                    atomicMultiSend: this.config.features?.evm?.atomicMultiSend || false,
                    atomicMultiSendLoaded: this.atomicMultiSend !== null
                }
            };
        } catch (error) {
            return {
                healthy: false,
                reason: error.message,
                enabled: this.enabled
            };
        }
    }
}

export default EVMService;