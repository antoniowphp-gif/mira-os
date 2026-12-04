const fs = require('fs');
const path = 'C:\\Users\\Antonio\\AppData\\Roaming\\miraos-local-dev\\sandbox-host\\state\\runtime-config.json';
try {
  const d = JSON.parse(fs.readFileSync(path, 'utf8'));
  console.log('providers:', Object.keys(d.providers || {}).join(', '));
  console.log('models count:', Object.keys(d.models || {}).length);
  console.log('default_model:', d.default_model);
  const entries = Object.entries(d.models || {});
  console.log('first 5 models:');
  for (const [k, v] of entries.slice(0, 5)) {
    console.log('  ', k, '->', JSON.stringify(v));
  }
} catch (e) {
  console.error('Error:', e.message);
}