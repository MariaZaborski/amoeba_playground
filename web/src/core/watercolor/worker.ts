import { serve, type Port } from '../rpc';
import { loadWasmWatercolor } from '../timeline/wasm';

serve(self as unknown as Port, async () => {
  const client = await loadWasmWatercolor();
  if (!client) throw new Error('the wasm module did not load');
  return client;
});
