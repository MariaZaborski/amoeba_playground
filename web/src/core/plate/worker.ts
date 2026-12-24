import { loadWasmPlate } from '../timeline/wasm';
import { answerPlates } from './port';

answerPlates(self as unknown as Parameters<typeof answerPlates>[0], loadWasmPlate);
