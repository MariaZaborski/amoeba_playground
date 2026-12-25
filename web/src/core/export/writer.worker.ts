import { serve, type Port } from '../rpc';
import { loadWriter } from './writer';

serve(self as unknown as Port, loadWriter);
