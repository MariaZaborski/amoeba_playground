import { serve, type Port } from '../rpc';
import { loadWasmTachie } from '../timeline/wasm';

serve(self as unknown as Port, async () => {
  const client = await loadWasmTachie();
  if (!client) throw new Error('the wasm module did not load');
  return client;
});
