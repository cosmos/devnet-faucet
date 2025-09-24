# Faucet Test Suite

Comprehensive testing for the devnet faucet system, including smart contract tests, API tests, and integration tests.

## Prerequisites

Install one of the following local blockchain tools:

### Option 1: Foundry (Recommended)
```bash
curl -L https://foundry.paradigm.xyz | bash
foundryup
```

### Option 2: Hardhat (Fallback)
Hardhat is included as a dev dependency and will be used automatically if Anvil is not available.

## Test Structure

```
test/
├── contracts/           # Foundry tests for smart contracts
│   ├── AtomicMultiSend.t.sol
│   └── Tokens.t.sol
├── api/                # API endpoint tests
│   └── faucet.test.js
├── integration/        # End-to-end integration tests
│   └── deployment.test.js
└── utils/             # Test utilities and helpers
    ├── setup.js       # Jest setup
    ├── local-network.js # Local blockchain management
    └── setup-local.js  # Local environment setup
```

## Running Tests

### Quick Start
```bash
# Install dependencies
npm install

# Run all tests
npm test
```

### Individual Test Suites

```bash
# Smart contract tests (Foundry)
npm run test:contracts

# API tests (Jest)
npm run test:api

# Integration tests
npm run test:integration

# Watch mode for development
npm run test:watch
```

### Manual Setup for Testing

If you want to set up the local environment manually:

```bash
# Start local network and deploy contracts
npm run test:setup

# In another terminal, run tests
npm test
```

## Test Configuration

Tests use a special configuration at `config/test.config.js` with:
- Local network endpoints (localhost:8545)
- Rate limiting disabled
- Smaller token amounts
- Test-specific database and logs

Environment variables are loaded from `.env.test`:
- Uses test mnemonic (never use in production!)
- Points to local network
- Disables rate limiting

## Local Network Options

The test suite automatically tries to use:
1. **Anvil** (Foundry) - Fastest, recommended
2. **Hardhat** - Fallback if Anvil not available

Both provide:
- Deterministic test accounts
- Instant mining
- Network forking capabilities
- Time manipulation for testing

## Smart Contract Tests

Located in `test/contracts/`, written in Solidity:

### AtomicMultiSend Tests
- Batch transfer functionality
- Multiple recipients
- Insufficient balance handling
- Authorization checks
- Empty transfers
- Array mismatch handling

### Token Tests
- Minting and burning
- Transfer operations
- Approval mechanisms
- Access control
- Edge cases

Run with: `npm run test:contracts` or `forge test -vvv`

## API Tests

Located in `test/api/`, using Jest and Supertest:

### Covered Endpoints
- Health checks
- Configuration retrieval
- Token distribution
- Balance queries
- Statistics
- Error handling

### Test Features
- Automatic network setup
- Contract deployment
- API server management
- Request/response validation

Run with: `npm run test:api`

## Integration Tests

Located in `test/integration/`, full end-to-end testing:

### Deployment Tests
- Token contract deployment
- AtomicMultiSend deployment
- Token minting
- Approval setup
- Batch transfers
- Artifact saving

Run with: `npm run test:integration`

## Test Utilities

### LocalNetwork Class
Manages local blockchain for testing:
```javascript
import { localNetwork } from '../utils/local-network.js';

// Start network
await localNetwork.startAnvil();

// Deploy contract
const contract = await localNetwork.deployContract('WBTC');

// Fund address
await localNetwork.fundAddress(address, '10');

// Snapshot/revert for test isolation
const snapshot = await localNetwork.snapshot();
await localNetwork.revert(snapshot);
```

### Test Helpers
Global utilities available in tests:
- `testHelpers.TEST_ADDRESSES` - Pre-generated test addresses
- `testHelpers.waitForTx()` - Wait for transaction confirmation
- `testHelpers.sleep()` - Delay utility
- `testHelpers.randomAddress()` - Generate random addresses

## Debugging Tests

### Verbose Output
```bash
# Foundry tests with stack traces
forge test -vvvv

# Jest tests with full logging
NODE_ENV=test LOG_LEVEL=debug npm run test:api
```

### Running Specific Tests
```bash
# Specific Foundry test
forge test --match-test testBatchTransfer

# Specific Jest test
npm run test:api -- --testNamePattern="should send tokens"
```

### Interactive Debugging
```bash
# Start local network manually
npx anvil

# Or with Hardhat
npx hardhat node

# Deploy contracts
NODE_ENV=test npm run deploy

# Run tests against running network
npm test
```

## CI/CD Integration

For GitHub Actions:
```yaml
- name: Install Foundry
  uses: foundry-rs/foundry-toolchain@v1

- name: Run tests
  run: |
    npm install
    npm test
```

## Common Issues

### "Anvil not found"
Install Foundry or tests will fall back to Hardhat automatically.

### "Port 8545 already in use"
Kill existing process: `lsof -ti:8545 | xargs kill`

### "Contract artifact not found"
Run `forge build` to compile contracts.

### "API timeout"
Increase Jest timeout in `jest.config.js` or specific test.

## Coverage

To generate coverage reports (requires additional setup):
```bash
# Foundry coverage
forge coverage

# Jest coverage
npm run test:api -- --coverage
```