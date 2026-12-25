import { canonicalize, sha256Hex } from '../findings/canonical-json.js';
import type { CxiDataset } from './dataset.types.js';

/**
 * The fingerprint of a dataset (M11.1 plan D3, D11): SHA-256 of the canonical JSON of everything in it except the
 * fingerprint itself. The header's versions, window and evaluation date are inside it, so the same records under a different
 * unit registry, vocabulary, layer version, window or evaluation date give a different fingerprint, and a later finding can
 * record exactly what it was given. Canonical JSON sorts keys and refuses values with no single form, so equal datasets give
 * equal bytes.
 */
export function datasetFingerprint(dataset: CxiDataset): string {
  return sha256Hex(canonicalize({ ...dataset, header: { ...dataset.header, fingerprint: null } }));
}
