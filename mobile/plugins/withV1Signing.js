const { withAppBuildGradle } = require("expo/config-plugins");

function enableLegacySigning(contents) {
  if (/v1SigningEnabled\s+true/.test(contents) && /v2SigningEnabled\s+true/.test(contents)) {
    return contents;
  }

  const findBlockEnd = (source, openingBrace) => {
    let depth = 0;
    for (let index = openingBrace; index < source.length; index += 1) {
      if (source[index] === "{") {
        depth += 1;
      } else if (source[index] === "}") {
        depth -= 1;
        if (depth === 0) {
          return index;
        }
      }
    }
    return -1;
  };

  const signingConfigsMatch = /\bsigningConfigs\s*\{/g.exec(contents);
  if (signingConfigsMatch) {
    const signingConfigsOpeningBrace = contents.indexOf("{", signingConfigsMatch.index);
    const signingConfigsEnd = findBlockEnd(contents, signingConfigsOpeningBrace);
    const signingConfigsContents = contents.slice(signingConfigsOpeningBrace + 1, signingConfigsEnd);
    const releaseMatch = /\brelease\s*\{/g.exec(signingConfigsContents);

    if (releaseMatch) {
      const releaseOpeningBrace = signingConfigsOpeningBrace + 1 + signingConfigsContents.indexOf("{", releaseMatch.index);
      return `${contents.slice(0, releaseOpeningBrace + 1)}\n            v1SigningEnabled true\n            v2SigningEnabled true${contents.slice(releaseOpeningBrace + 1)}`;
    }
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
