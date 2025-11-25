/**
 * Jest configuration for configuration system tests
 */

module.exports = {
    // Test environment
    testEnvironment: 'node',

    // Test file patterns
    testMatch: [
        '**/test/**/*.test.js'
    ],

    // Setup files
    setupFilesAfterEnv: ['<rootDir>/test/setup.js'],

    // Coverage configuration
    collectCoverage: true,
    collectCoverageFrom: [
        'src/core/ConfigManager.js',
        'src/ai/tools/ToolManager.js',
        'dashboard/server.js'
    ],
    coverageDirectory: 'test/coverage',
    coverageReporters: ['text', 'lcov', 'html'],

    // Test timeout (30 seconds for integration tests)
    testTimeout: 30000,

    // Clear mocks between tests
    clearMocks: true,

    // Restore mocks after each test
    restoreMocks: true,

    // Verbose output
    verbose: true,

    // Handle ES modules and CommonJS
    transform: {},
    extensionsToTreatAsEsm: [],

    // Module path mapping
    moduleNameMapper: {
        '^@/(.*)$': '<rootDir>/src/$1',
        '^@test/(.*)$': '<rootDir>/test/$1'
    },

    // Global setup and teardown
    globalSetup: '<rootDir>/test/globalSetup.js',
    globalTeardown: '<rootDir>/test/globalTeardown.js',

    // Test result processor
    testResultsProcessor: '<rootDir>/test/testResultsProcessor.js',

    // Error handling
    errorOnDeprecated: true,

    // Detect open handles (for cleanup verification)
    detectOpenHandles: true,

    // Force exit after tests complete
    forceExit: true,

    // Maximum worker processes
    maxWorkers: 4,

    // Bail after first test failure (for CI)
    bail: false,

    // Silent mode (reduce noise)
    silent: false,

    // Test name pattern (can be overridden via CLI)
    testNamePattern: undefined,

    // Watch mode configuration
    watchman: true,
    watchPathIgnorePatterns: [
        '<rootDir>/node_modules/',
        '<rootDir>/dashboard/node_modules/',
        '<rootDir>/test/coverage/',
        '<rootDir>/output/'
    ],

    // Module directories
    moduleDirectories: ['node_modules', 'src'],

    // File extensions
    moduleFileExtensions: ['js', 'json', 'node'],

    // Transform ignore patterns
    transformIgnorePatterns: [
        'node_modules/(?!(supertest)/)'
    ],

    // Setup files before framework
    setupFiles: [],

    // Test path ignore patterns
    testPathIgnorePatterns: [
        '<rootDir>/node_modules/',
        '<rootDir>/dashboard/node_modules/',
        '<rootDir>/output/'
    ],

    // Coverage threshold
    coverageThreshold: {
        global: {
            branches: 80,
            functions: 80,
            lines: 80,
            statements: 80
        },
        './src/core/ConfigManager.js': {
            branches: 90,
            functions: 90,
            lines: 90,
            statements: 90
        }
    },

    // Reporters
    reporters: [
        'default',
        ['jest-html-reporters', {
            publicPath: './test/coverage',
            filename: 'test-report.html',
            expand: true
        }]
    ]
};