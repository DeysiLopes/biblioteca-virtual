// Metro config — app mobile compartilhando src/core do PWA.
//
// 1) watchFolders inclui ../src: o código compartilhado (models, business)
//    mora no app web e é importado direto por caminho relativo.
// 2) resolveRequest redireciona módulos browser-only do core
//    (IndexedDB, BroadcastChannel, GIS, share) para adapters nativos
//    em src/adapters/. Assim o código compartilhado fica 100% intocado
//    e o Vite da web nunca vê os arquivos .ts do mobile.

const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');
const fs = require('fs');

const projectRoot = __dirname;
const sharedSrc = path.resolve(projectRoot, '../src');

const config = getDefaultConfig(projectRoot);

config.watchFolders = [sharedSrc];
config.resolver.nodeModulesPaths = [path.resolve(projectRoot, 'node_modules')];

// módulos do core que têm implementação nativa em src/adapters/
// (aumentar a lista quando o sync-manager entrar: share, cover-cache)
const ADAPTED = [
  'core/storage/idb',
  'core/auth/google-auth',
  'core/broadcast/channel',
];

config.resolver.resolveRequest = (context, moduleName, platform) => {
  const origin = context.originModulePath || '';
  // só redireciona imports feitos de dentro do código compartilhado
  if (origin.replace(/\\/g, '/').includes('/src/')) {
    const resolved = path.resolve(path.dirname(origin), moduleName).replace(/\\/g, '/');
    for (const suffix of ADAPTED) {
      if (resolved.endsWith(`/${suffix}`) || resolved.endsWith(`/${suffix}.ts`)) {
        const name = suffix.split('/').pop();
        const adapter = path.join(projectRoot, 'src/adapters', `${name}.ts`);
        if (fs.existsSync(adapter)) {
          return { type: 'sourceFile', filePath: adapter };
        }
      }
    }
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
