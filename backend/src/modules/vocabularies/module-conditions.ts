import { findTerm } from './vocabulary-registry.js';

/** Whether this is one of the conditions FEMME has a word for (the `condition-module` vocabulary). */
export const isModuleConditionCode = (code: string): boolean => Boolean(findTerm('condition-module', code));
