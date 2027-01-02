import { serve, type Port } from '../../core/rpc';
import { savePainting } from './saved';

serve(self as unknown as Port, async () => ({ savePainting }));
