// The one way the published rule is compiled, so the panel, the digest, the signature and the gate read the same sentences.
import { compilePolicy } from '../engine/policy-compiler.js';

export const compileRule = (rule) => compilePolicy(rule.policyText, { knownTeams: rule.knownTeams ?? [], readings: rule.readings ?? {} });
