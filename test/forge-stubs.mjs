// Lets src/index.js load outside Forge: these packages refuse to load, or read the real API, without its runtime.
import { registerHooks } from 'node:module';

export function stubForge(extra = {}) {
  const stubs = {
    '@forge/llm': "export const chat = async () => { throw new Error('No language model in tests.'); };",
    '@forge/teamwork-graph': "const none = async () => ({ success: false, error: 'No graph in tests.' }); export const graph = { setObjects: none, getObjectByExternalId: none, getObjectIndexStatusByExternalId: none };",
    ...extra,
  };
  registerHooks({
    resolve: (specifier, context, next) => (Object.hasOwn(stubs, specifier)
      ? { url: `data:text/javascript,${encodeURIComponent(stubs[specifier])}`, shortCircuit: true }
      : next(specifier, context)),
  });
}
