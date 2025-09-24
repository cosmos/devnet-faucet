/**
 * Jest configuration for API and integration testing
 */

export default {
  testEnvironment: 'node',
  extensionsToTreatAsEsm: ['.js'],

  // ESM support
  transform: {},
  moduleNameMapper: {
    '^(\\.{1,2}/.*)\\.js$': '$1',
  },

  // Test patterns
  testMatch: [
    '**/test/**/*.test.js',
    '**/test/**/*.spec.js',
  ],

  // Coverage
  collectCoverage: false,
  coverageDirectory: 'coverage',
  coveragePathIgnorePatterns: [
    '/node_modules/',
    '/test/',
    '/dist/',
    '/out/',
  ],

  // Setup
  setupFilesAfterEnv: ['<rootDir>/test/utils/setup.js'],

  // Timeouts
  testTimeout: 30000, // 30 seconds for blockchain operations

  // Globals
  globals: {
    __TEST__: true,
  },

  // Module directories
  moduleDirectories: ['node_modules', 'src'],

  // Verbose output
  verbose: true,
};