/**
 * Cosmos blockchain service for handling native token distributions
 * Can be completely disabled via feature toggles
 */

import { DirectSecp256k1Wallet, makeAuthInfoBytes, makeSignDoc } from "@cosmjs/proto-signing";
import { SigningStargateClient, accountFromAny } from "@cosmjs/stargate";
import { toHex, toBase64 } from '@cosmjs/encoding';
import { TxRaw } from "cosmjs-types/cosmos/tx/v1beta1/tx.js";
import { Any } from "cosmjs-types/google/protobuf/any.js";
import { MsgSend } from "cosmjs-types/cosmos/bank/v1beta1/tx.js";
import Long from "long";

class CosmosService {
    constructor(config, keyManager) {
        this.config = config;
        this.keyManager = keyManager;
        this.client = null;
        this.wallet = null;
        this.enabled = false;
    }

    /**
     * Initialize the Cosmos service if enabled
     */
    async initialize() {
        // Check if Cosmos features are enabled
        if (!this.config.features?.cosmos?.enabled) {
            console.log('Cosmos service disabled by configuration');
            this.enabled = false;
            return false;
        }

        try {
            // Validate required configuration
            const cosmosEndpoint = this.config.blockchain.endpoints.rpc_endpoint;
            if (!cosmosEndpoint) {
                throw new Error('Cosmos RPC endpoint not configured');
            }

            // Initialize wallet from key manager
            const privateKeyBytes = this.keyManager.getPrivateKeyBytes();
            this.wallet = await DirectSecp256k1Wallet.fromKey(
                privateKeyBytes,
                this.config.blockchain.sender.option.prefix || 'cosmos'
            );

            // Connect to Cosmos chain
            this.client = await SigningStargateClient.connectWithSigner(
                cosmosEndpoint,
                this.wallet
            );

            this.enabled = true;
            console.log('Cosmos service initialized successfully');

            // Log account info
            const accounts = await this.wallet.getAccounts();
            console.log('Cosmos address:', accounts[0].address);

            return true;
        } catch (error) {
            console.error('Failed to initialize Cosmos service:', error.message);
            this.enabled = false;
            return false;
        }
    }

    /**
     * Check if service is enabled and ready
     */
    isEnabled() {
        return this.enabled && this.client !== null;
    }

    /**
     * Get balance for the faucet account
     */
    async getBalance(denom = 'uatom') {
        if (!this.isEnabled()) {
            throw new Error('Cosmos service not enabled');
        }

        try {
            const accounts = await this.wallet.getAccounts();
            const address = accounts[0].address;
            const balance = await this.client.getBalance(address, denom);
            return balance;
        } catch (error) {
            console.error('Failed to get Cosmos balance:', error);
            throw error;
        }
    }

    /**
     * Get all balances for the faucet account
     */
    async getAllBalances() {
        if (!this.isEnabled()) {
            return [];
        }

        try {
            const accounts = await this.wallet.getAccounts();
            const address = accounts[0].address;
            const balances = await this.client.getAllBalances(address);
            return balances;
        } catch (error) {
            console.error('Failed to get all Cosmos balances:', error);
            return [];
        }
    }

    /**
     * Send native tokens to a recipient
     */
    async sendTokens(recipientAddress, amounts) {
        if (!this.isEnabled()) {
            throw new Error('Cosmos service not enabled');
        }

        // Check if native token distribution is enabled
        if (!this.config.features?.cosmos?.nativeTokens) {
            throw new Error('Cosmos native token distribution is disabled');
        }

        try {
            const accounts = await this.wallet.getAccounts();
            const senderAddress = accounts[0].address;

            // Validate recipient address
            if (!this.isValidCosmosAddress(recipientAddress)) {
                throw new Error('Invalid Cosmos address');
            }

            // Build send message
            const msg = {
                typeUrl: "/cosmos.bank.v1beta1.MsgSend",
                value: MsgSend.fromPartial({
                    fromAddress: senderAddress,
                    toAddress: recipientAddress,
                    amount: amounts
                })
            };

            // Get fee configuration
            const fee = this.config.blockchain.tx.fee.cosmos || {
                amount: [{ amount: "5000", denom: "uatom" }],
                gas: "200000"
            };

            // Sign and broadcast transaction
            const result = await this.client.signAndBroadcast(
                senderAddress,
                [msg],
                fee,
                `Faucet distribution to ${recipientAddress}`
            );

            if (result.code !== 0) {
                throw new Error(`Transaction failed: ${result.rawLog}`);
            }

            return {
                success: true,
                txHash: result.transactionHash,
                height: result.height,
                gasUsed: result.gasUsed,
                gasWanted: result.gasWanted
            };
        } catch (error) {
            console.error('Failed to send Cosmos tokens:', error);
            throw error;
        }
    }

    /**
     * Send IBC tokens (if enabled)
     */
    async sendIBCTokens(recipientAddress, amount, denom, channel) {
        if (!this.isEnabled()) {
            throw new Error('Cosmos service not enabled');
        }

        // Check if IBC transfers are enabled
        if (!this.config.features?.cosmos?.ibcTransfers) {
            throw new Error('IBC transfers are disabled');
        }

        // IBC transfer implementation would go here
        throw new Error('IBC transfers not yet implemented');
    }

    /**
     * Validate Cosmos address format
     */
    isValidCosmosAddress(address) {
        if (!address || typeof address !== 'string') {
            return false;
        }

        try {
            // Check if it starts with expected prefix
            const prefix = this.config.blockchain.sender.option?.prefix || 'cosmos';
            if (!address.startsWith(prefix)) {
                return false;
            }

            // Validate bech32 encoding
            const { prefix: decodedPrefix, words } = require('bech32').bech32.decode(address);
            return decodedPrefix === prefix && words.length > 0;
        } catch (error) {
            return false;
        }
    }

    /**
     * Query account information
     */
    async getAccountInfo(address) {
        if (!this.isEnabled()) {
            return null;
        }

        try {
            const account = await this.client.getAccount(address);
            return account;
        } catch (error) {
            console.error('Failed to get account info:', error);
            return null;
        }
    }

    /**
     * Get chain ID
     */
    async getChainId() {
        if (!this.isEnabled()) {
            return null;
        }

        try {
            const chainId = await this.client.getChainId();
            return chainId;
        } catch (error) {
            console.error('Failed to get chain ID:', error);
            return null;
        }
    }

    /**
     * Get current block height
     */
    async getHeight() {
        if (!this.isEnabled()) {
            return null;
        }

        try {
            const height = await this.client.getHeight();
            return height;
        } catch (error) {
            console.error('Failed to get block height:', error);
            return null;
        }
    }

    /**
     * Disconnect from the chain
     */
    async disconnect() {
        if (this.client) {
            this.client.disconnect();
            this.client = null;
        }
        this.wallet = null;
        this.enabled = false;
    }

    /**
     * Health check for Cosmos service
     */
    async healthCheck() {
        if (!this.isEnabled()) {
            return { healthy: false, reason: 'Service disabled' };
        }

        try {
            const height = await this.getHeight();
            const chainId = await this.getChainId();

            return {
                healthy: true,
                chainId,
                height,
                enabled: this.enabled,
                features: {
                    nativeTokens: this.config.features?.cosmos?.nativeTokens || false,
                    ibcTransfers: this.config.features?.cosmos?.ibcTransfers || false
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

export default CosmosService;