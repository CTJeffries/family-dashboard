const fs = require('fs');

/**
 * Parse .env file content into a key/value object.
 * Supports CRLF/LF, comments, blank lines, and optional matching quotes.
 */
function parseEnvContent(content) {
  const result = {};
  if (typeof content !== 'string') return result;

  const lines = content.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const eqIndex = trimmed.indexOf('=');
    if (eqIndex <= 0) continue;

    const key = trimmed.slice(0, eqIndex).trim();
    let value = trimmed.slice(eqIndex + 1).trim();
    if (
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) ||
       (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1);
    }

    if (key && value) {
      result[key] = value;
    }
  }

  return result;
}

/**
 * Load key=value pairs from a .env file into targetEnv without
 * overwriting variables already provided by the parent environment.
 */
function loadEnvFile(envPath, targetEnv = process.env) {
  if (!envPath || !fs.existsSync(envPath)) return {};

  const parsed = parseEnvContent(fs.readFileSync(envPath, 'utf8'));
  for (const [key, value] of Object.entries(parsed)) {
    if (targetEnv[key] === undefined) {
      targetEnv[key] = value;
    }
  }
  return parsed;
}

module.exports = {
  parseEnvContent,
  loadEnvFile
};
