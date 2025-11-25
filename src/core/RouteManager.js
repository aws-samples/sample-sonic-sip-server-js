"use strict";

const fs = require("fs");
const yaml = require("js-yaml");
const { getLogger } = require("../utils/logger");
const { SUPPORTED_LANGUAGES } = require("../configs");

const AI_PROVIDERS = {
  NovaProvider: require("../ai/nova/NovaProvider"),
};

const logger = getLogger("RouteManager");

const getRandomLanguage = () =>
  SUPPORTED_LANGUAGES[Math.floor(Math.random() * SUPPORTED_LANGUAGES.length)];

class RouteManager {
  constructor(configPath) {
    this.configPath = configPath;
    logger.info("RouteManager initialized - all users will use Nova Sonic");
  }

  loadConfig() {
    // No longer needed - all users go to Nova Sonic
    logger.info("Using simplified routing - all users go to Nova Sonic");
  }

  getUserConfig(username) {
    logger.debug(
      `Getting routing config for user: ${username} - using Nova Sonic`
    );

    // Always return Nova Sonic configuration
    return {
      languageTo: "en", // Default to English, could be made configurable
      provider: AI_PROVIDERS.NovaProvider,
    };
  }

  static async testAllProviders() {
    logger.info("==========================================");
    logger.info(" PROVIDER CONNECTIVITY TESTS");
    logger.info("==========================================");

    const results = [];

    for (const [providerName, ProviderClass] of Object.entries(AI_PROVIDERS)) {
      try {
        if (typeof ProviderClass.testConnectivity === "function") {
          const result = await ProviderClass.testConnectivity();

          results.push({ ...result, name: providerName });
        } else {
          logger.warn(
            `Provider ${providerName} does not have testConnectivity method`
          );
          results.push({
            name: providerName,
            success: false,
            provider: providerName,
            error: "testConnectivity method not implemented",
          });
        }
      } catch (error) {
        logger.error(`Failed to test ${providerName}:`, error);
        results.push({
          name: providerName,
          success: false,
          provider: providerName,
          error: error.message,
        });
      }
    }

    logger.info("Provider Connectivity Test Results:");
    for (const result of results) {
      if (result.success) {
        logger.info(
          `  ✓ ${result.provider}: Connected successfully (${result.connectionTimeMs}ms)`
        );
      } else {
        logger.warn(`  ✗ ${result.provider}: Failed - ${result.error}`);
      }
    }

    const successCount = results.filter((r) => r.success).length;
    const totalCount = results.length;

    logger.info("==========================================");
    logger.info(
      `Provider Tests Complete: ${successCount}/${totalCount} successful`
    );
    logger.info("==========================================");

    return results;
  }
}

module.exports = RouteManager;
