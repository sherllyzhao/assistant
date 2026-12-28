const { withAppBuildGradle } = require("expo/config-plugins");

function enableLegacySigning(contents) {
  if (/v1SigningEnabled\s+true/.test(contents) && /v2SigningEnabled\s+true/.test(contents)) {
    return contents;
  }

  const releaseBlock = /signingConfigs\s*\{[\s\S]*?release\s*\{/;
  if (releaseBlock.test(contents)) {
    return contents.replace(releaseBlock, (match) => `${match}\n        v1SigningEnabled true\n        v2SigningEnabled true`);
  }

  return `${contents}\n\nandroid {\n    signingConfigs {\n        release {\n            v1SigningEnabled true\n            v2SigningEnabled true\n        }\n    }\n}\n`;
}

module.exports = function withV1Signing(config) {
  return withAppBuildGradle(config, (configEntry) => {
    if (configEntry.modResults.language === "groovy") {
      configEntry.modResults.contents = enableLegacySigning(configEntry.modResults.contents);
    }
    return configEntry;
  });
};
