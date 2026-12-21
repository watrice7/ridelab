import type { Athlete } from '../analysis/types';
import { Importer } from './importer';

self.onmessage = async (e: MessageEvent<{ files: File[]; athlete: Athlete }>) => {
  const imp = new Importer(e.data.athlete, (p) => self.postMessage(p));
  await imp.run(e.data.files.map((f) => ({ name: f.name, blob: f })));
};
