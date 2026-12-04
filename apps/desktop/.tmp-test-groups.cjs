// Quick test: simulate what the IPC handler does
const fs = require('fs');
const path = 'C:\\Users\\Antonio\\AppData\\Roaming\\miraos-local-dev\\sandbox-host\\state\\runtime-config.json';
try {
  const d = JSON.parse(fs.readFileSync(path, 'utf8'));
  const providers = d.providers || {};
  const models = d.models || {};

  // Simulate runtimeProviderModelGroups
  const providersMap = new Map();
  for (const [rawProviderId, providerPayload] of Object.entries(providers)) {
    if (!providerPayload || typeof providerPayload !== 'object') continue;
    if (providerPayload.is_visible === false || providerPayload.hidden === true || providerPayload.disabled === true) continue;
    providersMap.set(rawProviderId, true);
  }

  const groupedModels = new Map();
  const addModel = (providerId, token, modelId) => {
    if (!groupedModels.has(providerId)) groupedModels.set(providerId, new Set());
    groupedModels.get(providerId).add({ token, model_id: modelId });
  };

  for (const [rawKey, modelPayload] of Object.entries(models)) {
    if (!modelPayload || typeof modelPayload !== 'object') continue;
    if (Array.isArray(modelPayload)) continue;
    const providerId = modelPayload.provider || '';
    const modelId = modelPayload.model || '';
    if (providerId && modelId) {
      const normalizedProviderId = providerId.trim();
      if (providersMap.has(normalizedProviderId)) {
        addModel(normalizedProviderId, rawKey, modelId.trim());
      }
    }
  }

  const groups = [];
  for (const [providerId, modelSet] of groupedModels) {
    groups.push({
      provider_id: providerId,
      providerId: providerId,
      models: Array.from(modelSet).map(m => ({
        token: m.token,
        model_id: m.model_id,
        id: m.model_id,
        label: m.model_id,
      })),
    });
  }

  console.log('providerModelGroups count:', groups.length);
  console.log('first group:', JSON.stringify(groups[0], null, 2).slice(0, 500));
} catch (e) {
  console.error('Error:', e.message);
}